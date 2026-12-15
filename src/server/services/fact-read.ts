import 'server-only';
import {db} from '../db';

export type FactRow={id:string;dataset:string;regionCode:string|null;sourceCode:string|null;sourceName:string;sourceSheet:string;sourceRow:number|null;sourceFile:string;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;value:unknown;endValue:unknown;category:string|null;raw:unknown;issues:unknown;metadata:unknown};

const defaultCodeSystem:Record<string,'BPS'|'KEMENDAGRI'>={idsd:'KEMENDAGRI','idsd-pillar':'KEMENDAGRI',poverty:'BPS',kfd:'KEMENDAGRI',eppd:'KEMENDAGRI',rpjmd:'KEMENDAGRI'};
const numericText=(value:unknown)=>/^\d+(?:\.\d+)?$/.test(String(value??''));

/** Projects the audit ledger to the exact rows eligible for the curated star-schema facts. */
export async function readFactRows(dataset:string):Promise<FactRow[]>{
 const client=db();
 const [observations,crosswalks,times]=await Promise.all([
  client.observation.findMany({where:{dataset},orderBy:[{updatedAt:'asc'},{id:'asc'}]}),
  client.regionCode.findMany({where:{verified:true},select:{system:true,code:true,regionCode:true,region:{select:{level:true}}}}),
  dataset==='rpjmd'?Promise.resolve([]):client.dimTime.findMany({select:{year:true}}),
 ]);
 const regionBySource=new Map(crosswalks.map(row=>[`${row.system}:${row.code}`,{code:row.regionCode,level:row.region.level}]));
 const validYears=new Set(times.map(row=>row.year));
 const projected=new Map<string,FactRow>();
 for(const row of observations){
  const metadata=(row.metadata&&typeof row.metadata==='object'?row.metadata:{}) as Record<string,unknown>;
  const system=String(metadata.codeSystem??defaultCodeSystem[dataset]??'KEMENDAGRI');
  const mapped=row.sourceCode?regionBySource.get(`${system}:${row.sourceCode}`):undefined;
  if(!mapped||!row.year)continue;
  if(dataset!=='rpjmd'&&!validYears.has(row.year))continue;
  if(dataset==='idsd-pillar'&&(mapped.level!=='PROV'||row.value===null))continue;
  if(dataset==='rpjmd'&&(mapped.level!=='PROV'||row.value===null||row.endValue===null||!row.indicator||row.year<2020||row.year>2030))continue;
  if(dataset==='poverty'&&!row.period)continue;
  const raw=(row.raw&&typeof row.raw==='object'?row.raw:{}) as Record<string,unknown>;
  if(dataset==='poverty'&&mapped.level!=='PROV'){
   const population=raw.jumlah_penduduk_miskin,line=raw.garis_kemiskinan;
   if(row.value===null||!numericText(population)||!/^\d+$/.test(String(line??'')))continue;
  }
  if(dataset==='rpjmd'&&(row.sourceName.length>100||row.indicator!.length>50||(row.category?.length??0)>20||(row.unit?.length??0)>50))continue;
  const period=(row.period??null)?.slice(0,20)??null;
  const code=mapped.code;
  const key=dataset==='idsd-pillar'?`${code}:${row.year}:${row.pillarId}`:
   dataset==='poverty'?`${code}:${row.year}:${period?.toLocaleLowerCase('id')??''}`:
   dataset==='rpjmd'?`${code}:${row.indicator}:${row.year}:${row.category??''}`:`${code}:${row.year}`;
  projected.set(key,{
   id:row.id,dataset,regionCode:code,sourceCode:row.sourceCode,sourceName:row.sourceName.slice(0,100),
   sourceSheet:row.sourceSheet,sourceRow:row.sourceRow,sourceFile:row.sourceFile,year:row.year,
   period,pillarId:row.pillarId,indicator:row.indicator?row.indicator.slice(0,50):null,
   unit:row.unit?row.unit.slice(0,50):null,
   value:row.value===null?null:dataset==='rpjmd'?String(row.value).slice(0,50):Number(row.value),
   endValue:row.endValue===null?null:dataset==='rpjmd'?String(row.endValue).slice(0,50):row.endValue,
   category:row.category?row.category.slice(0,dataset==='rpjmd'?20:50):null,raw:row.raw,issues:row.issues,metadata:row.metadata,
  });
 }
 return [...projected.values()];
}
