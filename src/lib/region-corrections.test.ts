import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as transfer from './data-transfer';

function service<T>(name:string, dependencies:Record<string,unknown>):T {
 const source=readFileSync('src/server/services/'+name+'.ts','utf8');
 const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const exports={};
 runInNewContext(output,{exports,require:(id:string)=>dependencies[id]});
 return exports as T;
}

const areas=[
 ['1201','1251','Kabupaten Tapanuli Tengah'],
 ['1202','1252','Kabupaten Tapanuli Utara'],
 ['1203','1253','Kabupaten Tapanuli Selatan'],
 ['1204','1254','Kabupaten Contoh'],
 ['1271','1279','Kota Contoh'],
 ['1205','1255','Kabupaten Nonaktif'],
];
const regions=areas.map(([code,,name])=>({code,name,level:code==='1271'?'KOTA':'KAB',active:code!=='1205'}));
const dimensions=areas.map(([dagri,bps,name])=>({codeDagri:Number(dagri),codeBps:Number(bps),nameBps:name,nameDagri:name,active:1}));
const db=()=>({
 region:{findMany:async()=>regions},regionCode:{findMany:async()=>[]},
 dimProvince:{findMany:async()=>[]},dimMunicipality:{findMany:async()=>dimensions},
});
const deps={'@/lib/data-transfer':transfer,'../db':{db}};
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

test('valid conflicting codes offer two manual fixes and no bulk match',async()=>{
 const row=await explain('1202',areas[0][2]);
 assert.equal(row.regionCorrection,null);
 assert.equal(row.findings[0].hasRegionMatch,false);
 assert.equal(row.regionChoices?.length,2);
 assert.equal(row.regionChoices?.find(c=>c.reason==='KEEP_NAME')?.code,'1201');
 assert.equal(row.regionChoices?.find(c=>c.reason==='KEEP_CODE')?.name,areas[1][2]);
 assert.equal(rules.matchImportRegion(row.original,mapping,await rules.geographyReferences(),'KEMENDAGRI'),null);
});
test('corrections follow BPS and exclude ineligible or ambiguous names',async()=>{
 const bps=await explain('1252',areas[0][2],'BPS');
 assert.equal(bps.regionChoices?.map(c=>c.code).join(','),'1251,1252');
 assert.equal((await explain('1202',areas[0][2],'KEMENDAGRI','PROV')).regionChoices?.length,0);
 assert.equal((await explain('1202','Contoh')).regionChoices?.some(c=>c.reason==='KEEP_NAME'),false);
 assert.equal((await explain('1202',areas[5][2])).regionChoices?.some(c=>c.reason==='KEEP_NAME'),false);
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
