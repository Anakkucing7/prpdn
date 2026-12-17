import 'server-only';
import {db} from '../db';

export type FactRow={id:string;dataset:string;regionCode:string|null;sourceCode:string|null;sourceName:string;sourceSheet:string;sourceRow:number|null;sourceFile:string;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;value:unknown;endValue:unknown;category:string|null;raw:unknown;issues:unknown;metadata:unknown};

type FactValue={
 code:number;
 name:string;
 year?:number;
 timeId?:number;
 row:number|null;
 value:unknown;
 pillarId?:number;
 category?:string|null;
 period?:string;
 indicator?:string;
 unit?:string|null;
 endValue?:unknown;
 population?:number|null;
 povertyLine?:number|null;
};

function factKey(dataset:string,region:string,year:number,pillarId:number|null,period:string|null,indicator:string|null,category:string|null){
 const folded=(value:string|null)=>value?.trim().toLowerCase()??'';
 return JSON.stringify([region,year,
  dataset==='idsd-pillar'?pillarId:null,
  dataset==='poverty'?folded(period):null,
  dataset==='rpjmd'?[folded(indicator),folded(category)]:null,
 ]);
}

async function curatedValues(dataset:string):Promise<FactValue[]>{
 const client=db();
 if(dataset==='idsd'){
  const [provinces,cities]=await Promise.all([client.factTotalIdsdProvince.findMany(),client.factTotalIdsdMunicipality.findMany()]);
  return [
   ...provinces.map(r=>({code:r.provinceCode,name:r.provinceName,timeId:r.timeId,row:r.no,value:r.value})),
   ...cities.map(r=>({code:r.municipalityCode,name:r.municipalityName,timeId:r.timeId,row:r.no,value:r.value})),
  ];
 }
 if(dataset==='idsd-pillar'){
  const rows=await client.factPillarScoreProvince.findMany();
  return rows.map(r=>({code:r.provinceCode,name:r.provinceName,timeId:r.timeId,row:r.no,value:r.value,pillarId:r.pillarId}));
 }
 if(dataset==='kfd'){
  const [provinces,cities]=await Promise.all([client.factKfdProvince.findMany(),client.factKfdMunicipality.findMany()]);
  return [
   ...provinces.map(r=>({code:r.provinceCode,name:r.provinceName,timeId:r.timeId,row:r.no,value:r.value,category:r.category})),
   ...cities.map(r=>({code:r.municipalityCode,name:r.municipalityName,timeId:r.timeId,row:r.no,value:r.value,category:r.category})),
  ];
 }
 if(dataset==='eppd'){
  const [provinces,cities]=await Promise.all([client.factEppdProvince.findMany(),client.factEppdMunicipality.findMany()]);
  return [
   ...provinces.map(r=>({code:r.provinceCode,name:r.provinceName,timeId:r.timeId,row:r.id,value:r.value,category:r.status})),
   ...cities.map(r=>({code:r.municipalityCode,name:r.municipalityName,timeId:r.timeId,row:r.no,value:r.value,category:r.status})),
  ];
 }
 if(dataset==='poverty'){
  const [provinces,cities]=await Promise.all([client.factPovertyProvince.findMany(),client.factPovertyMunicipality.findMany()]);
  return [
   ...provinces.map(r=>({code:r.provinceCode,name:r.provinceName,timeId:r.timeId,row:r.no,value:r.value,period:r.period,population:r.population,povertyLine:r.povertyLine})),
   ...cities.map(r=>({code:r.municipalityCode,name:r.municipalityName,timeId:r.timeId,row:r.no,value:r.value,period:r.period,population:r.population,povertyLine:r.povertyLine})),
  ];
 }
 if(dataset==='rpjmd'){
  const rows=await client.factRpjmdProvince.findMany();
  return rows.map(r=>({code:r.provinceCode,name:r.provinceName,year:r.year,row:r.sequence,value:r.startValue,endValue:r.endValue,indicator:r.indicator,category:r.type||null,unit:r.unit}));
 }
 return [];
}

/** Curated tables supply analytical values. The ledger supplies traceability only. */
export async function readFactRows(dataset:string):Promise<FactRow[]>{
 const client=db();
 const [facts,times,observations]=await Promise.all([
  curatedValues(dataset),
  dataset==='rpjmd'?Promise.resolve([]):client.dimTime.findMany({select:{id:true,year:true}}),
  client.observation.findMany({
   where:{dataset,regionCode:{not:null},year:{not:null}},orderBy:[{updatedAt:'asc'},{id:'asc'}],
   select:{id:true,regionCode:true,year:true,pillarId:true,period:true,indicator:true,category:true,sourceCode:true,sourceSheet:true,sourceRow:true,sourceFile:true,raw:true,issues:true,metadata:true},
  }),
 ]);
 const years=new Map(times.map(row=>[row.id,row.year]));
 const provenance=new Map(observations.map(row=>[factKey(dataset,row.regionCode!,row.year!,row.pillarId,row.period,row.indicator,row.category),row]));
 return facts.flatMap(fact=>{
  const year=fact.year??years.get(fact.timeId!);
  if(year===undefined)return [];
  const regionCode=String(fact.code),pillarId=fact.pillarId??null,period=fact.period??null,indicator=fact.indicator??null,category=fact.category??null;
  const key=factKey(dataset,regionCode,year,pillarId,period,indicator,category);
  const source=provenance.get(key);
  const raw=source?.raw&&typeof source.raw==='object'&&!Array.isArray(source.raw)?source.raw:{};
  return [{
   id:source?.id??`${dataset}:${key}`,dataset,regionCode,sourceCode:source?.sourceCode??regionCode,sourceName:fact.name,
   sourceSheet:source?.sourceSheet??dataset,sourceRow:source?.sourceRow??fact.row,sourceFile:source?.sourceFile??'TiDB',
   year,period,pillarId,indicator,category,unit:fact.unit??(dataset==='poverty'?'%':dataset==='kfd'?'rasio':dataset==='rpjmd'?null:'skor'),
   value:fact.value,endValue:fact.endValue??null,
   raw:dataset==='poverty'?{...raw,jumlah_penduduk_miskin:fact.population??null,garis_kemiskinan:fact.povertyLine??null}:raw,
   issues:source?.issues??[],metadata:source?.metadata??{codeSystem:'KEMENDAGRI'},
  }];
 });
}
