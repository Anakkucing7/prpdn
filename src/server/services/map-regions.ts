import 'server-only';
import {regions as workbookRegions,regionByCode,type RegionRecord} from '@/lib/regions';
import {db} from '../db';

export async function readMapRegions({fallback=false,includeInactive=false}:{fallback?:boolean;includeInactive?:boolean}={}):Promise<RegionRecord[]>{
 if(!process.env.DATABASE_URL)return workbookRegions;
 try{
  const rows=await db().region.findMany({
   select:{code:true,name:true,provinceCode:true,level:true,active:true,island:true,longitude:true,latitude:true,sourceRow:true},orderBy:{code:'asc'},
  });
  const byCode=new Map(rows.map(row=>[row.code,row]));
  return rows.filter(row=>includeInactive||row.active).map(row=>{
   const original=regionByCode.get(row.code);
   return {
    code:row.code,name:row.name,province:byCode.get(row.provinceCode)?.name??original?.province??'',
    island:row.island??original?.island??'',level:row.level,provinceCode:row.provinceCode,active:row.active,
    longitude:row.longitude??original?.longitude??null,latitude:row.latitude??original?.latitude??null,
    boundary:original?.boundary??false,boundaryIssue:original?.boundaryIssue??(original?.boundary?null:'Batas belum tersedia untuk wilayah ini.'),
    omittedRings:original?.omittedRings??0,sourceRow:row.sourceRow??original?.sourceRow??0,legacy:original?.legacy??[],masterEntry:!original,
   };
  });
 }catch(error){
  if(fallback)return workbookRegions;
  throw error;
 }
}
