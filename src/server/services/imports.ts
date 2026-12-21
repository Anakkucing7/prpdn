import 'server-only';
import {z} from 'zod';
import {Prisma,type User} from '@/generated/prisma/client';
import {db} from '../db';
import {HttpError} from '../access';
import {auditJson} from './masters';
import {datasets,identifyImportSource,defaultImportCodeSystem,reviewDecisionFilters,reviewFindingFilters,type BulkReviewResult,type TransferDataset,type Mapping,type TransferRow,type Finding} from '@/lib/data-transfer';
import {identity,normalize,references,resolvedDuplicates,validateMapping} from './import-rules';
import {explainImportRows} from './import-feedback';
import type {ParsedFile} from './import-files';
import {permitted,type Permissions} from '@/lib/permissions';
import {randomUUID} from 'node:crypto';

export type Actor=User&{role:{permissions:Prisma.JsonValue}};
function hasDatasetPermission(actor:Actor,dataset:string,action:'view'|'manage'){
 const key=dataset==='idsd-pillar'?'idsd':dataset;
 return Object.hasOwn(datasets,dataset)&&(actor.roleId==='super-admin'||permitted(actor.role.permissions as Permissions,key as 'idsd',action));
}
export function datasetPermission(actor:Actor,dataset:string,action:'view'|'manage'){
 if(!hasDatasetPermission(actor,dataset,action))throw new HttpError(403,'Izin dataset tidak mencukupi.');
}
const datasetSchema=z.enum(Object.keys(datasets) as [TransferDataset,...TransferDataset[]]);
const mappingSchema=z.record(z.string(),z.string().max(191));
function status(findings:Finding[]){return findings.some(f=>f.severity==='ERROR')?'ERROR':findings.length?'WARNING':'VALID';}
export function checkSource(batch:{filename:string;sheet:string;columns:unknown;dataset:string}){
 const columns=Array.isArray(batch.columns)?batch.columns.filter((column):column is string=>typeof column==='string'):[];
 const source=identifyImportSource(batch.filename,batch.sheet,columns);
 let issue:string|null=null;
 if(source.headerMismatch)issue='Nama berkas atau sheet tidak cocok dengan kolom indikator. Pilih sumber yang sesuai lalu unggah ulang.';
 else if(source.dataset&&source.dataset!==batch.dataset){
  issue=`Sumber terdeteksi sebagai ${datasets[source.dataset]}. Dataset batch adalah ${datasets[batch.dataset as TransferDataset]??batch.dataset}. Impor ulang dengan dataset yang sesuai.`;
 }else if(source.level==='KABKOTA'&&(batch.dataset==='idsd-pillar'||batch.dataset==='rpjmd')){
  issue='Kamus data kurasi menyediakan tabel ini untuk tingkat provinsi. Pilih berkas provinsi.';
 }
 return {issue,level:source.level};
}
function sqlRow(data:TransferRow):TransferRow{
 // Only analytical fields are decoded. IDs, prior decisions and metadata never grant authority.
 let raw:Record<string,unknown>={};
 if(typeof data.raw==='string'){
  try{const parsed:unknown=JSON.parse(data.raw);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))raw=parsed as Record<string,unknown>;}catch{throw new HttpError(422,'Data tambahan pada ekspor SQL PRPDN tidak valid.');}
 }
 const cell=(value:unknown)=>typeof value==='string'||typeof value==='number'?value:null;
 return {code:data.regionCode,name:data.sourceName,year:data.year,value:data.value,pillarId:data.pillarId,indicator:data.indicator,unit:data.unit,period:data.period,category:data.category,endValue:data.endValue,population:cell(raw.jumlah_penduduk_miskin),povertyLine:cell(raw.garis_kemiskinan)};
}
export async function stageFile(file:ParsedFile,datasetInput:unknown,mappingInput:unknown,actor:Actor,modeInput:unknown='REVIEW',codeSystemInput?:unknown){
 const dataset=datasetSchema.parse(datasetInput);datasetPermission(actor,dataset,'manage');
 const changeMode=z.enum(['REVIEW','ACCEPT_ALL']).parse(modeInput);
 if(!file.rows?.length||!file.columns||!file.sheet)throw new HttpError(422,'Pilih sheet berisi record.');
 const ledgerSql=file.sql&&file.sqlFormat!=='template';
 if(ledgerSql&&file.rows.some(r=>r.data.dataset!==dataset))throw new HttpError(422,'Dataset SQL harus sama dengan tujuan; satu dataset per batch.');
 const source=checkSource({filename:file.filename,sheet:file.sheet,columns:file.columns,dataset});
 if(!ledgerSql&&source.issue)throw new HttpError(422,source.issue);
 let mapping=mappingSchema.parse(mappingInput) as Mapping;
 if(ledgerSql){mapping={code:'code',name:'name',year:'year',value:'value',...(dataset==='idsd-pillar'?{pillarId:'pillarId'}:{}),...(dataset==='rpjmd'?{indicator:'indicator',unit:'unit',category:'category',endValue:'endValue'}:{}),...(dataset==='poverty'?{period:'period',population:'population',povertyLine:'povertyLine'}:{}),...(['kfd','eppd'].includes(dataset)?{category:'category'}:{})};}
 else validateMapping(mapping,file.columns,dataset);
 const codeSystem=ledgerSql?'KEMENDAGRI':z.enum(['BPS','KEMENDAGRI']).parse(codeSystemInput??defaultImportCodeSystem(dataset,mapping.code));
 const refs=await references(db(),dataset);
 const prepared=file.rows.map(row=>{const raw=ledgerSql?sqlRow(row.data):row.data;return {...row,source:raw,...normalize(raw,mapping,dataset,refs,codeSystem,ledgerSql?undefined:source.level)};});
 const counts=new Map<string,number>();for(const row of prepared)counts.set(row.key,(counts.get(row.key)||0)+1);
 for(const row of prepared)if(counts.get(row.key)!>1)row.findings.push({severity:'ERROR',code:'DUPLICATE',message:'Identitas berulang dalam batch. Koreksi kunci atau tolak baris duplikat sebelum persetujuan.'});
 return db().$transaction(async tx=>{
  const canAcceptAll=changeMode==='ACCEPT_ALL'&&prepared.every(r=>status(r.findings)!=='ERROR');
  const batch=await tx.importBatch.create({data:{filename:file.filename,sha256:file.sha256,size:file.size,dataset,sheet:file.sheet!,columns:ledgerSql?Object.keys(prepared[0].source):file.columns!,mapping:auditJson(mapping),changeMode,codeSystem,creatorId:actor.id,status:canAcceptAll||prepared.every(r=>r.identical&&status(r.findings)!=='ERROR')?'READY':'REVIEW'}});
  for(let i=0;i<prepared.length;i+=250)await tx.importRow.createMany({data:prepared.slice(i,i+250).map(r=>{const rowStatus=status(r.findings);const ignored=r.identical&&rowStatus!=='ERROR';const accepted=changeMode==='ACCEPT_ALL'&&rowStatus!=='ERROR';return {batchId:batch.id,rowNumber:r.rowNumber,original:auditJson(r.data),corrected:ledgerSql?auditJson(r.source):Prisma.DbNull,normalized:auditJson(r.normalized),findings:auditJson(r.findings),status:rowStatus,decision:ignored?'IGNORE':accepted?'ACCEPT':'PENDING',reviewNote:ignored?'Identik dengan data tersimpan; diabaikan otomatis.':accepted?'Diterima melalui opsi Terima seluruh perubahan.':null,reviewedBy:ignored||accepted?actor.id:null,reviewedAt:ignored||accepted?new Date():null};})});
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:file.sql?'SQL_IMPORT_STAGED':'IMPORT_STAGED',module:'import',entity:batch.id,after:{dataset,file:file.filename,sha256:file.sha256,rows:prepared.length,changeMode,acceptedAll:canAcceptAll}}});
  return {id:batch.id,version:batch.version};
 },{timeout:120000});
}
export async function batchAccess(id:string,actor:Actor,action:'view'|'manage'='view'){
 const batch=await db().importBatch.findUnique({where:{id}});if(!batch)throw new HttpError(404,'Batch tidak ditemukan.');
 if(batch.filename.toLowerCase().endsWith('.sql')&&actor.roleId!=='super-admin')throw new HttpError(403,'Batch SQL hanya dapat diakses Super Admin.');
 datasetPermission(actor,batch.dataset,action);return batch;
}
async function duplicateReview(client:Prisma.TransactionClient,batchId:string){
 const rows=await client.importRow.findMany({where:{batchId},select:{id:true,status:true,decision:true,findings:true,normalized:true}});
 return resolvedDuplicates(rows);
}
async function summary(id:string){
 const rows=await db().importRow.findMany({where:{batchId:id},select:{id:true,status:true,decision:true,findings:true}});
 const resolved=rows.some(r=>r.decision==='PENDING'&&r.status==='ERROR'&&(r.findings as Finding[]).some(f=>f.code==='DUPLICATE'))
  ?await duplicateReview(db(),id):resolvedDuplicates([]);
 const counts={total:0,valid:0,warning:0,error:0,regionErrors:0,accepted:0,rejected:0,pending:0,ignored:0,updates:0,inserts:0};
 for(const row of rows){
  const correction=resolved.get(row.id);
  const findings=correction?.findings??row.findings as Finding[];
  const quality=correction?status(findings):row.status;
  counts.total++;
  if(quality==='VALID')counts.valid++;
  if(quality==='WARNING')counts.warning++;
  if(quality==='ERROR'){
   counts.error++;
   if((row.decision==='PENDING'||row.decision==='REJECT')&&findings.some(f=>f.severity==='ERROR'&&['REGION','REGION_NAME','LEVEL'].includes(f.code)))counts.regionErrors++;
  }
  if(row.decision==='ACCEPT'){counts.accepted++;if(findings.some(f=>f.code==='DB_CONFLICT'))counts.updates++;else counts.inserts++;}
  else if(row.decision==='REJECT')counts.rejected++;
  else if(row.decision==='IGNORE')counts.ignored++;
  else counts.pending++;
 }
 return {counts,resolved};
}
async function replacementLinks(ids:string[],actor:Actor){
 if(!ids.length)return new Map<string,string>();
 const logs=await db().auditLog.findMany({
  where:{action:'IMPORT_RECOVERED_FOR_REVIEW',entity:{in:ids.map(id=>`import-recovery:${id}`)}},
  select:{entity:true,after:true},orderBy:{createdAt:'desc'},
 });
 const links=new Map<string,string>();
 for(const log of logs){
  const oldId=log.entity.slice('import-recovery:'.length);
  const nextId=log.after&&typeof log.after==='object'&&!Array.isArray(log.after)?log.after.batchId:undefined;
  if(typeof nextId==='string'&&nextId!==oldId&&!links.has(oldId))links.set(oldId,nextId);
 }
 if(!links.size)return links;
 const targets=await db().importBatch.findMany({where:{id:{in:[...new Set(links.values())]}},select:{id:true,dataset:true,filename:true}});
 const visible=new Set(targets.filter(t=>hasDatasetPermission(actor,t.dataset,'view')&&(actor.roleId==='super-admin'||!t.filename.toLowerCase().endsWith('.sql'))).map(t=>t.id));
 return new Map([...links].filter(([,target])=>visible.has(target)));
}
export async function batchHistory(actor:Actor,page=1){
 const allowed=Object.keys(datasets).filter(dataset=>hasDatasetPermission(actor,dataset,'view'));
 const where={dataset:{in:allowed},...(actor.roleId!=='super-admin'?{NOT:{filename:{endsWith:'.sql'}}}:{})};
 const size=15;
 const total=await db().importBatch.count({where});
 const currentPage=Math.max(1,Math.min(Math.trunc(page),Math.ceil(total/size)));
 const batches=await db().importBatch.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],take:size,skip:(currentPage-1)*size,include:{creator:{select:{name:true}}}});
 const [links,counts]=await Promise.all([replacementLinks(batches.filter(batch=>!!checkSource(batch).issue).map(batch=>batch.id),actor),Promise.all(batches.map(batch=>summary(batch.id)))]);
 return {rows:batches.map((batch,index)=>({...batch,counts:counts[index].counts,replacementBatchId:links.get(batch.id)??null})),total,page:currentPage,size};
}
export async function batchDetail(id:string,actor:Actor,query:URLSearchParams){
 await batchAccess(id,actor);
 const requestedPage=z.coerce.number().int().min(1).max(100000).parse(query.get('page')||1);
 const decision=z.enum(reviewDecisionFilters).parse(query.get('decision')||'all');
 const finding=z.enum(reviewFindingFilters).parse(query.get('finding')||'all');
 const batch=await db().importBatch.findUniqueOrThrow({where:{id},include:{creator:{select:{name:true}}}});
 const {counts,resolved}=await summary(id);
 const errors:Prisma.ImportRowWhereInput={status:'ERROR',...(resolved.size?{id:{notIn:[...resolved.keys()]}}:{})};
 const where:Prisma.ImportRowWhereInput={batchId:id,...(decision!=='all'?{decision}:{}),...(finding==='ERROR'?errors:{})};
 const reviewableWhere={AND:[where,{decision:{not:'IGNORE'}}]};
 const {issue:sourceIssue,level:sourceLevel}=checkSource(batch);
 const [total,reviewableTotal,blockedTotal,links]=await Promise.all([
  db().importRow.count({where}),
  db().importRow.count({where:reviewableWhere}),
  db().importRow.count({where:{AND:[reviewableWhere,errors]}}),
  replacementLinks(sourceIssue?[id]:[],actor),
 ]);
 const size=25;
 const page=Math.min(requestedPage,Math.max(1,Math.ceil(total/size)));
 const rows=await db().importRow.findMany({where,orderBy:{rowNumber:'asc'},take:size,skip:(page-1)*size});
 for(const row of rows){
  const correction=resolved.get(row.id);
  if(correction&&row.decision==='PENDING'){
   row.findings=correction.findings;
   row.status=status(correction.findings);
  }
 }
 return {...batch,sourceIssue,replacementBatchId:links.get(id)??null,canManageDataset:hasDatasetPermission(actor,batch.dataset,'manage'),rows:await explainImportRows(batch,rows,sourceLevel),total,reviewableTotal,blockedTotal,counts,page,size};
}
async function acceptedRowsByIdentity(tx:Prisma.TransactionClient,batchId:string,excludingId?:string){
 const rows=await tx.importRow.findMany({where:{batchId,decision:'ACCEPT',...(excludingId?{id:{not:excludingId}}:{})},select:{id:true,rowNumber:true,normalized:true},orderBy:{rowNumber:'asc'}});
 const byIdentity=new Map<string,Pick<(typeof rows)[number],'id'|'rowNumber'>>();
 for(const row of rows){
  const value=row.normalized;
  if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.dataset!=='string'||typeof value.year!=='number')continue;
  const key=identity(value as Parameters<typeof identity>[0]);
  if(!byIdentity.has(key))byIdentity.set(key,row);
 }
 return byIdentity;
}
const duplicateMessage=(rowNumber:number)=>`Baris ${rowNumber} sudah diterima dengan identitas yang sama. Koreksi identitas atau tolak salah satu baris.`;
const reviewSchema=z.object({batchVersion:z.number().int().positive(),rowId:z.string().max(191),version:z.number().int().positive(),decision:z.enum(['ACCEPT','REJECT','PENDING']),reviewNote:z.string().trim().max(2000),corrected:z.record(z.string().max(191),z.union([z.string().max(10000),z.number().finite(),z.null()])).optional()}).strict();
export async function reviewRow(id:string,input:unknown,actor:Actor){
 const payload=reviewSchema.parse(input);await batchAccess(id,actor,'manage');
 return db().$transaction(async tx=>{
  const batch=await tx.importBatch.update({where:{id,version:payload.batchVersion,status:{in:['REVIEW','READY']}},data:{version:{increment:1}}});
  const row=await tx.importRow.findUnique({where:{id:payload.rowId}});if(!row||row.batchId!==id)throw new HttpError(404,'Baris tidak ditemukan.');
  if(row.decision==='IGNORE')throw new HttpError(409,'Baris identik diabaikan otomatis dan tidak perlu ditinjau.');
  const corrected=payload.corrected??row.corrected??row.original;
  const source=checkSource(batch);
  if(source.issue)throw new HttpError(422,source.issue);
  const {normalized,findings,key}=normalize(corrected as TransferRow,batch.mapping as Mapping,batch.dataset as TransferDataset,await references(tx,batch.dataset),batch.codeSystem as 'BPS'|'KEMENDAGRI',source.level);
  if(payload.decision==='ACCEPT'&&findings.some(f=>f.severity==='ERROR'))throw new HttpError(422,'Koreksi kesalahan sebelum menerima baris.');
  if(payload.decision==='ACCEPT'){
   const duplicate=(await acceptedRowsByIdentity(tx,id,row.id)).get(key);
   if(duplicate)throw new HttpError(422,duplicateMessage(duplicate.rowNumber));
  }
  if((payload.decision==='REJECT'||payload.corrected||findings.length)&&!payload.reviewNote)throw new HttpError(422,'Catatan tinjauan wajib untuk penolakan, koreksi, atau peringatan.');
  await tx.importRow.update({where:{id:row.id,version:payload.version},data:{corrected:auditJson(corrected),normalized:auditJson(normalized),findings:auditJson(findings),status:status(findings),decision:payload.decision,reviewNote:payload.reviewNote,reviewedBy:actor.id,reviewedAt:new Date(),version:{increment:1}}});
  const pending=await tx.importRow.count({where:{batchId:id,decision:'PENDING'}});
  await tx.importBatch.update({where:{id},data:{status:!pending?'READY':'REVIEW'}});
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:`ROW_${payload.decision}`,module:'validation',entity:row.id,before:auditJson({decision:row.decision,corrected:row.corrected}),after:auditJson({decision:payload.decision,corrected,reviewNote:payload.reviewNote})}});
  return {version:batch.version};
 },{timeout:30000});
}
const bulkReviewFields={
 batchVersion:z.number().int().positive(),
 decision:z.enum(['ACCEPT','REJECT','PENDING']),
 expectedCount:z.number().int().positive().optional(),
};
const reviewIds=z.array(z.string().min(1).max(191)).max(10000);
const bulkReviewSchema=z.union([
 z.object({...bulkReviewFields,rowIds:reviewIds.min(1)}).strict(),
 z.object({
  ...bulkReviewFields,
  allMatching:z.literal(true),
  rowDecisionFilter:z.enum(reviewDecisionFilters),
  rowFindingFilter:z.enum(reviewFindingFilters).optional(),
  excludedRowIds:reviewIds,
 }).strict(),
]);
const hasImportConflict=(findings:Finding[])=>findings.some(finding=>finding.code==='DB_CONFLICT');

export async function reviewRows(id:string,input:unknown,actor:Actor):Promise<BulkReviewResult&{version:number}>{
 const payload=bulkReviewSchema.parse(input);
 const ids='rowIds' in payload?payload.rowIds:payload.excludedRowIds;
 if(new Set(ids).size!==ids.length)throw new HttpError(422,'Daftar pilihan berisi ID berulang.');
 await batchAccess(id,actor,'manage');
 return db().$transaction(async tx=>{
  const batch=await tx.importBatch.update({
   where:{id,version:payload.batchVersion,status:{in:['REVIEW','READY']}},
   data:{version:{increment:1}},
  });
  const source=checkSource(batch);
  if(source.issue)throw new HttpError(422,source.issue);
  const where:Prisma.ImportRowWhereInput={batchId:id,decision:{not:'IGNORE'}};
  const errorFilter='allMatching' in payload&&payload.rowFindingFilter==='ERROR';
  const resolved=payload.decision==='ACCEPT'||errorFilter?await duplicateReview(tx,id):resolvedDuplicates([]);
  if('rowIds' in payload){
   where.id={in:payload.rowIds};
  }else{
   if(payload.rowDecisionFilter!=='all')where.decision={equals:payload.rowDecisionFilter,not:'IGNORE'};
   if(payload.rowFindingFilter==='ERROR')where.status='ERROR';
   const excluded=errorFilter?[...payload.excludedRowIds,...resolved.keys()]:payload.excludedRowIds;
   if(excluded.length)where.id={notIn:excluded};
  }
  const count=await tx.importRow.count({where});
  const expectedCount='rowIds' in payload?payload.rowIds.length:payload.expectedCount;
  if(expectedCount!==undefined&&count!==expectedCount)throw new HttpError(409,'Jumlah pilihan sudah berubah. Muat ulang batch sebelum meninjau kembali.');
  if(!count)throw new HttpError(422,'Tidak ada baris yang dapat ditinjau pada pilihan ini.');

  const note=payload.decision==='ACCEPT'?'Diterima melalui tinjauan massal.':payload.decision==='REJECT'?'Ditolak melalui tinjauan massal.':null;
  const data={decision:payload.decision,reviewNote:note,reviewedBy:note?actor.id:null,reviewedAt:note?new Date():null,version:{increment:1}};
  const skippedExamples:BulkReviewResult['skippedExamples']=[];
  let applied=0;
  if(payload.decision==='ACCEPT'){
   const accepted=await acceptedRowsByIdentity(tx,id);
   let refs:Awaited<ReturnType<typeof references>>|undefined;
   const mapping=batch.mapping as Mapping;
   const dataset=batch.dataset as TransferDataset;
   const codeSystem=batch.codeSystem as 'BPS'|'KEMENDAGRI';
   let lastRow=0;
   while(true){
    const rows=await tx.importRow.findMany({
     where:{...where,rowNumber:{gt:lastRow}},orderBy:{rowNumber:'asc'},take:250,
     select:{id:true,rowNumber:true,status:true,corrected:true,original:true,findings:true},
    });
    if(!rows.length)break;
    const acceptableIds:string[]=[];
    for(const row of rows){
     const correction=resolved.get(row.id);
     const sourceFindings=correction?.findings??row.findings as Finding[];
     let reason=sourceFindings.find(finding=>finding.severity==='ERROR')?.message;
     if(!reason&&row.status==='ERROR'&&!correction)reason='Ada kesalahan sumber yang perlu dikoreksi.';
     if(!reason){
      refs??=await references(tx,batch.dataset);
      const {findings,key,normalized}=normalize((row.corrected??row.original) as TransferRow,mapping,dataset,refs,codeSystem,source.level);
      reason=findings.find(finding=>finding.severity==='ERROR')?.message;
      if(correction&&key!==correction.key)reason='Identitas baris berubah. Periksa kembali sebelum menerima.';
      if(!reason&&hasImportConflict(findings)!==hasImportConflict(sourceFindings)){
       reason='Data tersimpan berubah sejak baris ini diperiksa. Tinjau kembali sebelum menerima.';
      }
      const duplicate=accepted.get(key);
      if(!reason&&duplicate&&duplicate.id!==row.id)reason=duplicateMessage(duplicate.rowNumber);
      if(!reason)accepted.set(key,row);
      if(!reason&&correction){
       await tx.importRow.update({where:{id:row.id,batchId:id,decision:'PENDING'},data:{
        ...data,normalized:auditJson(normalized),findings:auditJson(findings),status:status(findings),
       }});
       applied++;
       continue;
      }
     }
     if(reason){
      if(skippedExamples.length<5)skippedExamples.push({rowNumber:row.rowNumber,reason});
     }else{
      acceptableIds.push(row.id);
     }
    }
    if(acceptableIds.length){
     const updated=await tx.importRow.updateMany({where:{batchId:id,id:{in:acceptableIds}},data});
     applied+=updated.count;
    }
    lastRow=rows[rows.length-1].rowNumber;
   }
  }else{
   applied=(await tx.importRow.updateMany({where,data})).count;
  }

  const skipped=count-applied;
  const pending=await tx.importRow.count({where:{batchId:id,decision:'PENDING'}});
  await tx.importBatch.update({where:{id},data:{status:pending?'REVIEW':'READY'}});
  const selection='rowIds' in payload?{rowIds:payload.rowIds}:{decisionFilter:payload.rowDecisionFilter,findingFilter:payload.rowFindingFilter??'all',excludedRowIds:payload.excludedRowIds};
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:`ROWS_${payload.decision}`,module:'validation',entity:id,after:{count:applied,skipped,...selection}}});
  return {version:batch.version,count:applied,skipped,skippedExamples};
 },{timeout:120000});
}
export async function finishBatch(id:string,input:unknown,actor:Actor){
 const payload=z.object({version:z.number().int().positive(),action:z.enum(['COMMIT','REJECT']),note:z.string().trim().max(2000)}).strict().parse(input);
 if(!['administrator','super-admin'].includes(actor.roleId))throw new HttpError(403,'Persetujuan batch hanya dapat dilakukan Administrator atau Super Admin.');
 await batchAccess(id,actor,'manage');
 if(payload.action==='REJECT'&&!payload.note)throw new HttpError(422,'Alasan penolakan batch wajib diisi.');
 return db().$transaction(async tx=>{
  // ponytail: serialize batch commits through one DB row; use per-dataset locks if import throughput requires it.
  await tx.datasetMetadata.upsert({where:{key:'import-commit-lock'},create:{key:'import-commit-lock',value:{}},update:{updatedAt:new Date()}});
  const batch=await tx.importBatch.update({where:{id,version:payload.version,status:{in:payload.action==='COMMIT'?['READY']:['REVIEW','READY']}},data:{status:payload.action==='COMMIT'?'IMPORTING':'REJECTED',version:{increment:1}}});
  const rows=await tx.importRow.findMany({where:{batchId:id},orderBy:{rowNumber:'asc'}});
  if(payload.action==='COMMIT'){
   const source=checkSource(batch);
   if(source.issue)throw new HttpError(422,source.issue);
   if(rows.some(r=>r.decision==='PENDING')||(!rows.some(r=>r.decision==='ACCEPT')&&!rows.some(r=>r.decision==='IGNORE')))throw new HttpError(409,'Semua baris harus ditinjau dan minimal satu baris diterima atau identik yang diabaikan.');
   const refs=await references(tx,batch.dataset),keys=new Set<string>();
   const records:Prisma.ObservationCreateManyInput[]=[];
   for(const row of rows.filter(r=>r.decision==='ACCEPT')){
    const {normalized:n,findings,key}=normalize((row.corrected??row.original) as TransferRow,batch.mapping as Mapping,batch.dataset as TransferDataset,refs,batch.codeSystem as 'BPS'|'KEMENDAGRI',source.level);
    if(findings.some(f=>f.severity==='ERROR')||keys.has(key))throw new HttpError(409,`Baris ${row.rowNumber} memiliki konflik atau referensi berubah. Kembalikan keputusan baris untuk ditinjau; tidak ada record yang disimpan.`);
    const wasUpdate=(row.findings as Finding[]).some(f=>f.code==='DB_CONFLICT'),isUpdate=findings.some(f=>f.code==='DB_CONFLICT');
    if(wasUpdate!==isUpdate)throw new HttpError(409,`Data untuk baris ${row.rowNumber} berubah setelah ditinjau. Muat ulang batch dan tinjau ulang sebelum menyetujui.`);
    if(findings.length&&!row.reviewNote)throw new HttpError(409,`Baris ${row.rowNumber} memerlukan catatan tinjauan.`);
    keys.add(key);
    const original=row.original as Record<string,unknown>;
    const supplemental=batch.filename.toLowerCase().endsWith('.sql')&&typeof original.raw==='string'?JSON.parse(original.raw):{};
    const payloadRaw={...supplemental,...original,...(row.corrected as object|null)};
    if(n.dataset==='poverty'){
     payloadRaw.jumlah_penduduk_miskin=n.population===null?null:Number(n.population);
     payloadRaw.garis_kemiskinan=n.povertyLine===null?null:Number(n.povertyLine);
    }
    records.push({id:randomUUID(),dataset:n.dataset,sourceSheet:batch.sheet==='PRPDN'?String(original.sourceSheet).slice(0,80):batch.sheet,sourceRow:row.rowNumber,sourceFile:batch.filename,sourceCode:n.code,regionCode:n.regionCode,sourceName:n.name,year:n.year,yearId:n.yearId,pillarId:n.pillarId,period:n.period,indicator:n.indicator,unit:n.unit,value:n.value,endValue:n.endValue,category:n.category,raw:auditJson(payloadRaw),issues:auditJson(findings.map(f=>f.message)),metadata:{reviewer:row.reviewedBy,reviewNote:row.reviewNote,importRow:row.id,codeSystem:batch.codeSystem},importKey:key,batchId:id});
   }
   const existingByKey=new Map<string,typeof refs.observations>();
   for(const observation of refs.observations){const key=identity(observation);existingByKey.set(key,[...(existingByKey.get(key)??[]),observation]);}
   const inserts:Prisma.ObservationCreateManyInput[]=[];
   const stored:Prisma.ObservationCreateManyInput[]=[];
   for(const record of records){
    const matches=existingByKey.get(record.importKey!)??[];
    if(matches.length>1)throw new HttpError(409,'Ada beberapa record lama dengan identitas yang sama. Rapikan data lama sebelum mengganti; tidak ada record yang disimpan.');
    if(matches[0]){
     const data={...record} as Record<string,unknown>;
     delete data.id;delete data.createdAt;delete data.updatedAt;
     await tx.observation.update({where:{id:matches[0].id},data:data as Prisma.ObservationUncheckedUpdateInput});
     stored.push({...record,id:matches[0].id});
    }else {inserts.push(record);stored.push(record);}
   }
   for(let i=0;i<inserts.length;i+=250)await tx.observation.createMany({data:inserts.slice(i,i+250)});
   const sqlClient=tx as unknown as {$executeRawUnsafe(query:string,...values:unknown[]):Promise<number>};
   const curatedRows:Record<string,unknown[]>={};
   const factSpec=(dataset:string,level:'PROV'|'KAB')=>{
    const specs:Record<string,{table:string;columns:string[];keyCount:number;values:(r:Prisma.ObservationCreateManyInput,sequence:number)=>unknown[]}|null>={
     'idsd:PROV':{table:'fact_total_idsd_prov',columns:['no','id_waktu','id_provinsi','nama_provinsi','skor_idsd_total','level_wilayah'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.value,'PROV']},
     'idsd:KAB':{table:'fact_total_idsd_kabkota',columns:['no','id_waktu','id_kabkota','nama_kabkota','skor_idsd_total'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.value]},
     'idsd-pillar:PROV':{table:'fact_skor_pilar_prov',columns:['no','id_waktu','id_pilar','id_provinsi','nama_provinsi','skor_pilar'],keyCount:3,values:(r,n)=>[r.sourceRow??n,r.year,r.pillarId,Number(r.regionCode),r.sourceName,r.value]},
     'idsd-pillar:KAB':null,
     'kfd:PROV':{table:'fact_kfd_prov',columns:['no','id_waktu','id_provinsi','nama_provinsi_kfd','rasio_kfd','kategori_kfd'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.value,r.category]},
     'kfd:KAB':{table:'fact_kfd_kabkota',columns:['no','id_waktu','id_kabkota_kfd','nama_kabkota_kfd','rasio_kfd','kategori_kfd'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.value,r.category]},
     'eppd:PROV':{table:'fact_eppd_prov',columns:['id_eppd','id_waktu','id_provinsi_eppd','nama_provinsi_eppd','skor_eppd','status_eppd'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.value,r.category]},
     'eppd:KAB':{table:'fact_eppd_kabkota',columns:['no','id_waktu','id_provinsi_eppd','id_kabkota_eppd','nama_kabkota_eppd','skor_eppd','status_eppd'],keyCount:2,values:(r,n)=>[r.sourceRow??n,r.year,Number(refs.regions.find(x=>x.code===r.regionCode)?.provinceCode),Number(r.regionCode),r.sourceName,r.value,r.category]},
     'poverty:PROV':{table:'fact_kemiskinan_prov',columns:['no_urut','id_waktu','id_provinsi_kemiskinan','nama_provinsi_kemiskinan','bulan','persentase_penduduk_miskin','jumlah_penduduk_miskin','garis_kemiskinan'],keyCount:3,values:(r,n)=>{const raw=r.raw as Record<string,unknown>;return[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.period,r.value,raw.jumlah_penduduk_miskin??null,raw.garis_kemiskinan??null]}},
     'poverty:KAB':{table:'fact_kemiskinan_kabkota',columns:['no_urut','id_waktu','id_kabkota','nama_kabkota','bulan','persentase_penduduk_miskin','jumlah_penduduk_miskin','garis_kemiskinan'],keyCount:3,values:(r,n)=>{const raw=r.raw as Record<string,unknown>;return[r.sourceRow??n,r.year,Number(r.regionCode),r.sourceName,r.period,r.value,raw.jumlah_penduduk_miskin??null,raw.garis_kemiskinan??null]}},
     'rpjmd:PROV':{table:'fact_rpjmd_prov',columns:['no_urut','id_provinsi','nama_provinsi','indikator_rpjmd','tahun_kinerja','nilai_awal','nilai_akhir','tipe','satuan'],keyCount:4,values:(r,n)=>[r.sourceRow??n,Number(r.regionCode),r.sourceName,String(r.indicator??'').slice(0,50),r.year,String(r.value??''),String(r.endValue??''),r.category??'',r.unit?String(r.unit).slice(0,50):null]},
    };
    return specs[`${dataset}:${level}`];
   };
   for(const record of stored){
    const region=refs.regions.find(r=>r.code===record.regionCode);if(!region)throw new HttpError(409,'Dimensi wilayah belum tersedia; tidak ada record yang ditulis.');
    const spec=factSpec(record.dataset,region.level==='PROV'?'PROV':'KAB');if(!spec)throw new HttpError(409,'Tidak ada tabel fakta kurasi untuk kombinasi dataset dan tingkat wilayah.');
    const timeId=record.dataset==='rpjmd'?record.year:refs.curatedYears.get(Number(record.year));
    const rows=curatedRows[spec.table]??[];
    rows.push({spec,values:spec.values({...record,year:timeId},rows.length+1)});
    curatedRows[spec.table]=rows;
   }
   for(const entries of Object.values(curatedRows)){
    const {spec}=entries[0] as {spec:{table:string;columns:string[];keyCount:number}};
    const placeholders=spec.columns.map(()=>'?').join(',');
    const updateColumns=spec.columns.map(c=>`\`${c}\`=VALUES(\`${c}\`)`).join(',');
    const columns=spec.columns.map(c=>`\`${c}\``).join(',');
    for(let offset=0;offset<entries.length;offset+=100){
     const chunk=entries.slice(offset,offset+100),valueRows=chunk.map(()=>`(${placeholders})`).join(',');
     const query=`INSERT INTO \`${spec.table}\` (${columns}) VALUES ${valueRows} ON DUPLICATE KEY UPDATE ${updateColumns}`;
     await sqlClient.$executeRawUnsafe(query,...chunk.flatMap(entry=>(entry as {values:unknown[]}).values));
    }
   }
  }
  const result=await tx.importBatch.update({where:{id},data:{status:payload.action==='COMMIT'?'COMPLETED':'REJECTED',approvedBy:actor.id,approvedAt:new Date()}});
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:payload.action==='COMMIT'?'IMPORT_COMMITTED':'IMPORT_REJECTED',module:'validation',entity:id,after:{status:result.status,accepted:rows.filter(r=>r.decision==='ACCEPT').length,rejected:rows.filter(r=>r.decision==='REJECT').length,note:payload.note}}});
  return {status:result.status};
 },{isolationLevel:'ReadCommitted',timeout:120000});
}
