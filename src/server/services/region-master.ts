import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import release from '../../data/region-reference-release.json';
import history from '../../data/region-kemendagri-history.json';
import spatial from '../../data/spatial-reference.json';

const administrativeAreas=new Map(spatial.regions.map(area=>[area.code,area]));

// BPS decree 135/2026 uses shorter names on a few headings. Key by BPS,
// since the same digits may identify a different city under Kemendagri.
const updatedNames:Readonly<Record<string,string>>=release.bpsNames;
export const currentBpsName=(code:string)=>updatedNames[code];

// Pinned BPS SIG bridge checked by scripts/verify-region-reference.mjs.
// Do not make live external requests during batch approval.
const lines=readFileSync(join(process.cwd(),'references','region-codes-bps-2025.csv'),'utf8').trim().split(/\r?\n/).slice(1);
export const regionReference=lines.map(line=>{
 const [,bps,nameBps,code,dotted,nameDagri,parent,level]=line.split(',');
 return {bps,nameBps,code,dotted,nameDagri,parent,level};
});
const byCode=new Map(regionReference.map(row=>[row.code,row]));
const byBps=new Map(regionReference.map(row=>[row.bps,row]));
export const bridgeBpsName=(code:string)=>byBps.get(code)?.nameBps??'';
if(byCode.size!==552||byBps.size!==552||regionReference.length!==552)throw Error('Acuan kode wilayah tidak lengkap atau ganda.');

export const canonicalName=(value:string)=>value.toLocaleUpperCase('id').trim().replace(/^(?:PROVINSI\s+|PEMERINTAH\s+|KABUPATEN\s+|KAB\.\s*|KAB\s+|KOTA\s+)+/,'').replace(/[.]/g,'').replace(/\s+/g,' ').trim().replace(/^DKI JAKARTA$/,'DAERAH KHUSUS IBUKOTA JAKARTA').replace(/^DI YOGYAKARTA$/,'DAERAH ISTIMEWA YOGYAKARTA').replace(/\s/g,'');

export function nameLevel(name:string){
 const prefix=/^(?:PEMERINTAH\s+)?(KABUPATEN\b|KAB\.|KAB\b|KOTA\b|PROVINSI\b)/i.exec(name.trim())?.[1]?.toUpperCase();
 return prefix==='KOTA'?'KOTA':prefix==='PROVINSI'?'PROV':prefix?'KAB':null;
}

type Area={name:string;level:string;active:boolean;provinceCode:string|null};
type Dimension={codeBps:number;nameBps:string;nameDagri:string;level:string;active:number;type?:number;codeDagriDotted?:string};
const compatible=(name:string,expected:string,level:string)=>
 (!nameLevel(name)||nameLevel(name)===level)&&canonicalName(name)===canonicalName(expected);

// Historical PUM codes are scoped to Kemendagri, never registered as global aliases.
const previous=new Map<string,{current:string;name:string}>(Object.entries(history));
export function historicalKemendagri(code:string){
 if(byCode.has(code))return undefined;
 return previous.get(code);
}
const compatibleBps=(name:string,row:typeof regionReference[number])=>
 compatible(name,row.nameBps,row.level)||!!(currentBpsName(row.bps)&&compatible(name,currentBpsName(row.bps),row.level));

export function checkRegionEntry(code:string,bps:string,nameDagri:string,nameBps:string,level:string){
 const row=byCode.get(code)??byBps.get(bps);
 if(!row)return {verified:false};
 if(row.code!==code||row.bps!==bps||row.level!==level||
  !compatible(nameDagri,row.nameDagri,level)||!compatibleBps(nameBps,row)){
  return {verified:false,problem:'Periksa acuan 2025. Kemendagri '+row.dotted+' adalah '+row.nameDagri+' dan berpasangan dengan BPS '+row.bps+' ('+row.nameBps+').'};
 }
 return {verified:true};
}

export function auditRegionMaster(areas:ReadonlyMap<string,Area>,dimensions:ReadonlyMap<string,Dimension>,aliases:ReadonlyMap<string,string>){
 const problems=new Map<string,string>();
 const usable=new Set<string>();
 const codes=new Set([...byCode.keys(),...areas.keys(),...dimensions.keys()]);
 const owners=new Map<string,string>();
 const conflicts=new Set<string>();
 for(const [code,dim] of dimensions){
  const bps=String(dim.codeBps);
  const owner=owners.get(bps);
  if(owner&&owner!==code){conflicts.add(code);conflicts.add(owner);}
  owners.set(bps,code);
 }
 function problem(code:string){
  const row=byCode.get(code),area=areas.get(code),dim=dimensions.get(code);
  const official=administrativeAreas.get(code);
  if(!official)return 'Belum ada di peta BIG edisi '+release.bigEdition+'.';
  if(!row)return 'Belum ada di tabel padanan BPS dan Kemendagri.';
  if(official.level!==row.level||official.provinceCode!==row.parent||!compatible(official.name,row.nameDagri,row.level))
   return 'Kode, nama, jenis atau provinsi induk berbeda antara BIG dan tabel padanan.';
  if(!area||!dim)return 'Belum lengkap di database.';
  if(!area.active||dim.active!==1)return 'Wilayah tidak aktif.';
  if(conflicts.has(code)||String(dim.codeBps)!==row.bps||
    aliases.get('BPS:'+row.bps)!==code||aliases.get('KEMENDAGRI:'+code)!==code)
   return 'Pasangan kode BPS dan Kemendagri belum cocok atau belum diverifikasi.';
  if(area.level!==row.level||dim.level!==row.level||
    (row.level!=='PROV'&&(dim.type!==(row.level==='KOTA'?2:1)||dim.codeDagriDotted!==row.dotted)))
   return 'Periksa jenis wilayah dan format kode Kemendagri.';
  if(!compatible(area.name,row.nameDagri,row.level)||!compatible(dim.nameDagri,row.nameDagri,row.level)||!compatibleBps(dim.nameBps,row))
   return 'Nama wilayah berbeda dari acuan.';
  if(row.level!=='PROV'&&(area.provinceCode!==row.parent||!usable.has(row.parent)||byCode.get(row.parent)?.bps!==row.bps.slice(0,2)))
   return 'Provinsi induk belum cocok atau belum terverifikasi.';
 }
 let provinces=0;
 // Validate parents before children, regardless of database or CSV ordering.
 for(const code of [...codes].sort((a,b)=>a.length-b.length)){
  const reason=problem(code);
  if(reason)problems.set(code,reason);
  else{
   usable.add(code);
   if(code.length===2)provinces++;
  }
 }
 return {usable,problems,summary:{
  provinces,municipalities:usable.size-provinces,unlinked:problems.size,
  issues:[...problems].map(([code,reason])=>({code,name:byCode.get(code)?.nameDagri??areas.get(code)?.name??'',reason})),
 }};
}

export function referenceOwner(system:'BPS'|'KEMENDAGRI',code:string){
 return (system==='BPS'?byBps:byCode).get(code)?.code;
}
