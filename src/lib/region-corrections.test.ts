import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import * as permissions from './permissions';
import {Prisma} from '@/generated/prisma/client';
import * as transfer from './data-transfer';
import * as master from '../server/services/region-master';
import spatial from '../data/spatial-reference.json';

function service<T>(name:string, dependencies:Record<string,unknown>):T {
 const source=readFileSync('src/server/services/'+name+'.ts','utf8');
 const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const exports={};
 runInNewContext(output,{exports,require:(id:string)=>dependencies[id]});
 return exports as T;
}

const regions=spatial.regions.map(region=>({...region,active:true}));
const dimensions=master.regionReference.map(r=>({codeDagri:Number(r.code),codeBps:Number(r.bps),nameBps:r.nameBps,nameDagri:r.nameDagri,active:1,level:r.level,type:r.level==='KOTA'?2:1,codeDagriDotted:r.dotted}));
const aliases=master.regionReference.flatMap(r=>[{system:'KEMENDAGRI',code:r.code,regionCode:r.code},{system:'BPS',code:r.bps,regionCode:r.code}]);
const areas=[['1201','1204','Kabupaten Tapanuli Tengah'],['1202','1205','Kabupaten Tapanuli Utara']];
const db=()=>({
 region:{findMany:async()=>regions},regionCode:{findMany:async()=>aliases},
 dimProvince:{findMany:async()=>dimensions.filter(d=>d.level==='PROV')},dimMunicipality:{findMany:async()=>dimensions.filter(d=>d.level!=='PROV')},
});
const deps={'@/lib/data-transfer':transfer,'../db':{db},'./region-master':master};
const rules=service<typeof import('../server/services/import-rules')>('import-rules',deps);
type Explain=(batch:unknown,rows:unknown[],level:string)=>Promise<transfer.StagedRow[]>;
const {explainImportRows}=service<{explainImportRows:Explain}>('import-feedback',{...deps,'./import-rules':rules});
const mapping={code:'id_kabkota_kfd',name:'nama_kabkota_kfd'};
const raw=(code:string,name:string)=>({[mapping.code]:code,[mapping.name]:name,rasio_kfd:1.282});
async function explain(code:string,name:string,codeSystem='KEMENDAGRI',level='KABKOTA'){
 const [row]=await explainImportRows({codeSystem,dataset:'kfd',mapping},[{
  original:raw(code,name),findings:[{code:'REGION_NAME',severity:'ERROR',message:'Nama berbeda'}],
 }],level);
 return row;
}

test('all 552 bridge codes agree with the BIG map and both systems resolve to the same area',async()=>{
 const refs=await rules.geographyReferences();
 assert.deepEqual(refs.master.summary,{provinces:38,municipalities:514,unlinked:0,issues:[]});
 for(const row of master.regionReference){
  assert.equal(rules.lookupImportRegion(row.bps,'BPS',refs)?.region.code,row.code);
  assert.equal(rules.lookupImportRegion(row.dotted,'KEMENDAGRI',refs)?.region.code,row.code);
 }
 assert.ok(master.checkRegionEntry('1201','1205',areas[0][2],areas[0][2],'KAB').problem);
 assert.equal(master.checkRegionEntry('9999','9999','Baru','Baru','KAB').verified,false);
});
test('BPS 135/2026 headings follow BPS codes even where the same Kemendagri digits refer to another city',async()=>{
 const refs=await rules.geographyReferences();
 for(const [code,name] of [['3171','Jakarta Selatan'],['3101','Kepulauan Seribu'],['7108','Kepulauan Siau Tagulandang Biaro'],['1277','Padangsidimpuan'],['7206','Toli-Toli'],['7209','Tojo Una-Una']]){
  assert.equal(rules.matchImportRegion(raw(code,name),mapping,refs,'BPS')?.reason,'EXACT');
 }
 assert.equal(rules.matchImportRegion(raw('3171','Jakarta Selatan'),mapping,refs,'KEMENDAGRI')?.targetCode,'3174');
 assert.equal(rules.matchImportRegion(raw('3171','Kabupaten Jakarta Selatan'),mapping,refs,'BPS'),null);
 const jakarta=refs.geoDimensions.get('3174')!;
 refs.geoDimensions.set('3174',{...jakarta,nameBps:'KOTA JAKARTA SELATAN'});
 assert.equal(rules.matchImportRegion(raw('3171','KOTA ADM. JAKARTA SELATAN'),mapping,refs,'BPS')?.reason,'EXACT');
});
test('missing, conflicting, inactive or unverified master records cannot drive corrections',async()=>{
 const refs=await rules.geographyReferences();
 for(const scenario of ['alias','parent','name','inactive','duplicate','level','missing']){
  const areasByCode=new Map(refs.byRegionCode),dims=new Map(refs.geoDimensions),codes=new Map(refs.sourceRegions);
  const area=areasByCode.get('1201')!;
  if(scenario==='alias')codes.set('BPS:1204','1202');
  if(scenario==='parent')codes.delete('KEMENDAGRI:12');
  if(scenario==='name')areasByCode.set('1201',{...area,name:'Kabupaten Tapanuli Utara'});
  if(scenario==='inactive')areasByCode.set('1201',{...area,active:false});
  if(scenario==='duplicate')dims.set('1202',{...dims.get('1202')!,codeBps:1204});
  if(scenario==='level')areasByCode.set('1201',{...area,level:'KOTA'});
  if(scenario==='missing')dims.delete('1201');
  const audit=master.auditRegionMaster(areasByCode,dims,codes);
  const changed={...refs,master:audit,byRegionCode:areasByCode,geoDimensions:dims,sourceRegions:codes};
  assert.ok(audit.problems.has('1201'),scenario);
  assert.match(rules.masterProblem('1204','BPS',changed)??'',/tim kurasi/);
  assert.equal(rules.manualRegionChoices(raw('1201',areas[1][2]),mapping,changed,'KEMENDAGRI').length,0);
  assert.ok(audit.usable.has('1109'));
  assert.equal(rules.lookupImportRegion('1204','BPS',changed),null);
  assert.equal(rules.matchImportRegion(raw('1201','Kabupaten Tapanuli Tengha'),mapping,changed,'KEMENDAGRI'),null);
  assert.equal(rules.manualRegionChoices(raw('1202',areas[0][2]),mapping,changed,'KEMENDAGRI').some(choice=>choice.code==='1201'),false);
 }
});
test('conflicting valid identities do not receive an automatic match',async()=>{
 const row=await explain('1202',areas[0][2]);
 assert.equal(row.regionCorrection,null);
 assert.equal(row.findings[0].hasRegionMatch,false);
 assert.equal(row.regionChoices?.length,2);
 assert.equal(row.regionChoices?.find(c=>c.reason==='KEEP_NAME')?.code,'1201');
 assert.equal(row.regionChoices?.find(c=>c.reason==='KEEP_CODE')?.name,areas[1][2]);
 assert.equal(rules.matchImportRegion(row.original,mapping,await rules.geographyReferences(),'KEMENDAGRI'),null);
});
test('corrections follow BPS and exclude ineligible or ambiguous names',async()=>{
 const bps=await explain('1205',areas[0][2],'BPS');
 assert.equal(bps.regionChoices?.map(c=>c.code).join(','),'1204,1205');
 assert.equal((await explain('1202',areas[0][2],'KEMENDAGRI','PROV')).regionChoices?.length,0);
 assert.equal((await explain('1202','Bandung')).regionChoices?.some(c=>c.reason==='KEEP_NAME'),false);
});
test('simple spelling errors keep one suggestion and leave source data intact',async()=>{
 const name=await explain('1201','Kabupaten Tapanuli Tengha');
 assert.equal(name.regionCorrection?.reason,'NAME_TYPO');
 assert.equal(name.regionCorrection?.name,areas[0][2]);
 assert.equal(name.regionChoices?.length,0);
 assert.equal(name.original[mapping.name],'Kabupaten Tapanuli Tengha');
 assert.equal(name.original.rasio_kfd,1.282);
 const code=await explain('1291',areas[0][2]);
 assert.equal(code.regionCorrection?.reason,'CODE_TYPO');
 assert.equal(code.regionCorrection?.code,'1201');
});

test('batch corrections require a specific source choice and skip ambiguous, duplicate and rejected rows',async()=>{
 const batch={id:'example',version:2,filename:'fact_kfd_kabkota.csv',dataset:'kfd',mapping:{...mapping,year:'year',value:'rasio_kfd'},codeSystem:'KEMENDAGRI',status:'REVIEW'};
 const row={id:'first',rowNumber:2,version:1,status:'ERROR',decision:'PENDING',findings:[{severity:'ERROR',code:'REGION_NAME'}],
  original:{...raw('1202',areas[0][2]),year:2022}};
 const rows=[row,{...row,id:'rejected',decision:'REJECT'},{...row,id:'ambiguous',original:{...row.original,[mapping.name]:'Contoh',[mapping.code]:'1203'}}];
 const empty={findMany:async()=>[]};
 const database={...db(),year:empty,dimTime:{findMany:async()=>[{year:2022,id:2022}]},dimPillarIdsd:empty,indicator:empty,
  observation:empty,importRow:{findMany:async()=>rows}};
 const dependencies={...deps,'../db':{db:()=>database},'node:crypto':{createHash},'@/generated/prisma/client':{Prisma}};
 type Preview=(id:string,actor:unknown,mode?:transfer.RegionMatchMode)=>Promise<transfer.RegionMatchPreview>;
 const {previewRegionMatches:preview}=service<{previewRegionMatches:Preview}>('region-matching',{
  ...dependencies,zod:{z},'@/lib/permissions':permissions,'../access':{HttpError:Error},
  './import-rules':service('import-rules',dependencies),'./imports':{batchAccess:async()=>batch,checkSource:()=>({level:'KABKOTA'})},
 });
 const admin={roleId:'administrator',role:{permissions:permissions.initialPermissions('administrator')}};
 await assert.rejects(preview(batch.id,{roleId:'operator',role:{permissions:{}}},'KEEP_NAME'));
 assert.equal((await preview(batch.id,admin)).suggestions.length,0);
 const names=await preview(batch.id,admin,'KEEP_NAME');
 const codes=await preview(batch.id,admin,'KEEP_CODE');
 assert.equal(names.suggestions.length,1);
 assert.equal(names.suggestions[0].rowId,'first');
 assert.equal(names.suggestions[0].targetCode,'1201');
 assert.equal(codes.suggestions[0].targetName,areas[1][2]);
 assert.notEqual(names.fingerprint,codes.fingerprint);
 rows.push({...row,id:'duplicate'});
 assert.equal((await preview(batch.id,admin,'KEEP_NAME')).suggestions.length,0);
});
