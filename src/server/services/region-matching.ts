import 'server-only';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {Prisma,type ImportBatch} from '@/generated/prisma/client';
import {datasets,regionMatchModes,regionMatchLabels,type RegionMatchMode,type Finding,type RegionMatchPreview,type RegionMatchSuggestion,type Mapping,type Normalized,type TransferDataset,type TransferRow} from '@/lib/data-transfer';
import {canApproveImport,effectivePermissions,permitted,type Permissions} from '@/lib/permissions';
import {HttpError} from '../access';
import {db} from '../db';
import {batchAccess,checkSource,type Actor} from './imports';
import {identity,manualRegionChoices,matchImportRegion,normalize,references,resolvedDuplicates} from './import-rules';
import {auditJson} from './masters';

const regionFindings=new Set(['REGION','REGION_NAME','LEVEL','REGION_MASTER']);
const openStatuses=['REVIEW','READY'];

function requireMatchApproval(actor:Actor){
 const permissions=effectivePermissions(actor.roleId,actor.role.permissions as Permissions);
 if(!canApproveImport(actor.roleId,permissions)||!permitted(permissions,'validation','manage')){
  throw new HttpError(403,'Pemadanan wilayah membutuhkan izin tinjauan dan persetujuan Administrator atau Super Admin.');
 }
}

async function buildMatchPlan(tx:Prisma.TransactionClient,batch:ImportBatch,mode:RegionMatchMode){
 const mapping=batch.mapping as Mapping;
 const source=checkSource(batch);
 if(!Object.hasOwn(datasets,batch.dataset)||source.issue||batch.filename.toLowerCase().endsWith('.sql')||!mapping.code||!mapping.name){
  throw new HttpError(422,'Pemadanan tersedia untuk batch spreadsheet dengan dataset yang sesuai serta kolom kode dan nama wilayah.');
 }
 const dataset=batch.dataset as TransferDataset;
 const codeSystem=batch.codeSystem==='BPS'?'BPS':'KEMENDAGRI';
 const rows=await tx.importRow.findMany({where:{batchId:batch.id},orderBy:{rowNumber:'asc'},select:{id:true,rowNumber:true,version:true,original:true,corrected:true,normalized:true,findings:true,status:true,decision:true}});
 const refs=await references(tx,dataset);
 const master=refs.master.summary;
 const resolved=resolvedDuplicates(rows);
 const reserved=new Map<string,number>();
 const candidates=[];
 let pendingErrors=0;

 for(const row of rows){
  const normalized=row.normalized as unknown as Normalized|null;
  const findings=row.findings as Finding[];
  const badRegion=findings.some(finding=>finding.severity==='ERROR'&&regionFindings.has(finding.code));
  if(normalized?.regionCode&&row.decision!=='REJECT'&&(!badRegion||row.decision==='ACCEPT'||row.decision==='IGNORE')){
   const key=identity(normalized);
   reserved.set(key,(reserved.get(key)??0)+1);
  }
  if(row.status==='ERROR'&&row.decision==='PENDING'&&!resolved.has(row.id))pendingErrors++;
  if(row.status!=='ERROR'||!badRegion||(row.decision!=='PENDING'&&row.decision!=='REJECT'))continue;

  const raw=(row.corrected??row.original) as TransferRow;
  const safe=matchImportRegion(raw,mapping,refs,codeSystem);
  let match:(Omit<NonNullable<typeof safe>,'reason'>&{reason:NonNullable<RegionMatchSuggestion['reason']>})|null=safe;
  if(mode!=='SAFE'){
   // Only an explicit admin choice can resolve conflicting, valid identities.
   if(safe||row.decision!=='PENDING')continue;
   const choices=manualRegionChoices(raw,mapping,refs,codeSystem,source.level);
   const chosen=choices.find(choice=>choice.reason===mode);
   if(choices.length!==2||!chosen)continue;
   match={
    system:codeSystem,reason:chosen.reason,targetCode:chosen.code,targetName:chosen.name,
    sourceCode:String(raw[mapping.code]??''),sourceName:String(raw[mapping.name]??''),
    corrected:{...raw,[mapping.code]:chosen.code,[mapping.name]:chosen.name},
   };
  }
  if(!match)continue;
  const verified=normalize(match.corrected,mapping,dataset,refs,codeSystem,source.level);
  if(!verified.normalized.regionCode||verified.findings.some(finding=>finding.severity==='ERROR'))continue;
  if(!refs.byRegionCode.get(verified.normalized.regionCode)?.active||!refs.geoDimensions.get(verified.normalized.regionCode)?.active)continue;

  const suggestion:RegionMatchSuggestion={
   rowId:row.id,rowNumber:row.rowNumber,year:verified.normalized.year,value:verified.normalized.value,
   sourceCode:match.sourceCode,sourceName:match.sourceName,matchedSystem:match.system,reason:match.reason,
   targetCode:match.targetCode,kemendagriCode:verified.normalized.regionCode,targetName:match.targetName,
   bpsCode:String(refs.geoDimensions.get(verified.normalized.regionCode)!.codeBps),
   previousDecision:row.decision,decision:verified.identical?'IGNORE':'ACCEPT',findings:verified.findings,
  };
  candidates.push({suggestion,version:row.version,key:verified.key,normalized:verified.normalized,corrected:match.corrected});
  reserved.set(verified.key,(reserved.get(verified.key)??0)+1);
 }

 // If several rows point to the same region and year, leave all of them for manual review.
 const plans=candidates.filter(candidate=>reserved.get(candidate.key)===1);
 const preview:RegionMatchPreview={
  mode,version:batch.version,
  fingerprint:createHash('sha256').update(JSON.stringify([batch.id,mode,plans])).digest('hex'),
  codeSystem,master,manualCount:pendingErrors-plans.filter(plan=>plan.suggestion.previousDecision==='PENDING').length,suggestions:plans.map(plan=>plan.suggestion),
 };
 return {plans,preview};
}

export async function previewRegionMatches(id:string,actor:Actor,mode:unknown='SAFE'){
 requireMatchApproval(actor);
 const batch=await batchAccess(id,actor,'manage');
 if(!openStatuses.includes(batch.status))throw new HttpError(409,'Batch sudah ditutup.');
 return (await buildMatchPlan(db(),batch,z.enum(regionMatchModes).parse(mode))).preview;
}

const approvalSchema=z.object({
 mode:z.enum(regionMatchModes).default('SAFE'),
 version:z.number().int().positive(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),rowIds:z.array(z.string().min(1).max(191)).min(1).max(10000),
}).strict();

export async function applyRegionMatches(id:string,input:unknown,actor:Actor){
 requireMatchApproval(actor);
 const payload=approvalSchema.parse(input);
 const selected=new Set(payload.rowIds);
 if(selected.size!==payload.rowIds.length)throw new HttpError(422,'Daftar pilihan berisi baris berulang.');
 await batchAccess(id,actor,'manage');

 return db().$transaction(async tx=>{
  const batch=await tx.importBatch.update({where:{id,version:payload.version,status:{in:openStatuses}},data:{version:{increment:1}}});
  const {plans,preview}=await buildMatchPlan(tx,batch,payload.mode);
  const changes=plans.filter(plan=>selected.has(plan.suggestion.rowId));
  if(payload.fingerprint!==preview.fingerprint||changes.length!==selected.size){
   throw new HttpError(409,'Hasil pemadanan sudah berubah. Muat ulang preview sebelum menyetujui.');
  }

  const reviewedAt=new Date();
  // Bound SQL size and network round trips, while keeping the whole approval atomic.
  for(let i=0;i<changes.length;i+=50){
   const group=changes.slice(i,i+50);
   const perRow=(value:(plan:typeof group[number])=>string)=>Prisma.sql`CASE id ${Prisma.join(
    group.map(plan=>Prisma.sql`WHEN ${plan.suggestion.rowId} THEN ${value(plan)}`),' '
   )} END`;
   const guards=Prisma.join(group.map(({suggestion,version})=>Prisma.sql`(id=${suggestion.rowId} AND version=${version} AND decision=${suggestion.previousDecision})`),' OR ');
   const updated=await tx.$executeRaw(Prisma.sql`
    UPDATE ImportRow SET
     corrected=JSON_EXTRACT(${perRow(plan=>JSON.stringify(plan.corrected))}, '$'),
     normalized=JSON_EXTRACT(${perRow(plan=>JSON.stringify(plan.normalized))}, '$'),
     findings=JSON_EXTRACT(${perRow(plan=>JSON.stringify(plan.suggestion.findings))}, '$'),
     status=${perRow(({suggestion})=>suggestion.findings.length?'WARNING':'VALID')},
     decision=${perRow(({suggestion})=>suggestion.decision)},
     reviewNote=${perRow(({suggestion:s})=>`${regionMatchLabels[payload.mode]} · ${s.sourceCode} ${s.sourceName} → ${s.targetCode} ${s.targetName}.`)},
     reviewedBy=${actor.id}, reviewedAt=${reviewedAt}, version=version+1
    WHERE batchId=${id} AND (${guards})
   `);
   if(updated!==group.length)throw new HttpError(409,'Ada baris yang berubah. Muat ulang pratinjau sebelum menyimpan.');
  }
  const pending=await tx.importRow.count({where:{batchId:id,decision:'PENDING'}});
  await tx.importBatch.update({where:{id},data:{status:pending?'REVIEW':'READY'}});
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:'REGION_MATCH_APPROVED',module:'validation',entity:id,
   after:auditJson({count:changes.length,mode:preview.mode,codeSystem:preview.codeSystem,rows:changes.map(({suggestion})=>suggestion)}),
  }});
  return {count:changes.length,pending};
 },{timeout:120000});
}
