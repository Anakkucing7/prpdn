import 'server-only';
import {db} from '../db';

export type FactRow={id:string;dataset:string;regionCode:string|null;sourceCode:string|null;sourceName:string;sourceSheet:string;sourceRow:number|null;sourceFile:string;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;value:unknown;endValue:unknown;category:string|null;raw:unknown;issues:unknown;metadata:unknown};

const delegates:Record<string,string[]>={
 idsd:['factTotalIdsdProvince','factTotalIdsdMunicipality'],
 'idsd-pillar':['factPillarScoreProvince','factPillarScoreMunicipality'],
 kfd:['factKfdProvince','factKfdMunicipality'],
 poverty:['factPovertyProvince','factPovertyMunicipality'],
 eppd:['factEppdProvince','factEppdMunicipality'],
 rpjmd:['factRpjmdProvince'],
};

/** Reads level-specific fact partitions and presents the legacy analytical row shape. */
export async function readFactRows(dataset:string):Promise<FactRow[]>{
 const client=db() as unknown as Record<string,{findMany():Promise<Record<string,unknown>[]>}>;
 const rows=await Promise.all((delegates[dataset]??[]).map(name=>client[name].findMany()));
 return rows.flat().map(row=>({
  id:String(row.id),dataset,regionCode:(row.provinceCode??row.municipalityCode??null) as string|null,
  sourceCode:row.sourceCode as string|null,sourceName:String(row.sourceName),sourceSheet:String(row.sourceSheet),sourceRow:row.sourceRow as number|null,
  sourceFile:String(row.sourceFile),year:row.year as number|null,period:(row.period??null) as string|null,pillarId:(row.pillarId??null) as number|null,
  indicator:(row.indicator??null) as string|null,unit:(row.unit??null) as string|null,value:row.value??null,endValue:(row.endValue??null) as unknown,
  category:(row.category??null) as string|null,raw:row.raw,issues:row.issues,metadata:row.metadata,
 }));
}
