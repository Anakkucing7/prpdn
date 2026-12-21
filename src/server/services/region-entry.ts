import 'server-only';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Prisma,User} from '@/generated/prisma/client';
import {regionEntryLabels,regionLevels,type RegionEntryField,type RegionEntryPreview} from '@/lib/region-entry';
import {regionTemplate} from '@/lib/import-templates';
import {db} from '../db';
import {HttpError} from '../access';
import {auditJson} from './masters';
import type {ParsedFile} from './import-files';
import {checkRegionEntry} from './region-master';

const cellText=(value:unknown)=>typeof value==='number'?String(value):value??'';
const text=(max:number,required=true)=>z.preprocess(cellText,z.string().trim().min(required?1:0,'Isi kolom ini.').max(max));
const dagri=(value:string)=>value.trim().replace(/^(\d{2})\.(\d{2})$/,'$1$2');
const coordinate=(min:number,max:number)=>z.preprocess(value=>{
 const cell=cellText(value);
 return typeof cell==='string'&&/^[+-]?\d+(?:[.,]\d+)?$/.test(cell.trim())?Number(cell.trim().replace(',','.')):undefined;
},z.number({error:'Isi koordinat dengan angka desimal.'}).finite()
 .min(min,'Koordinat minimal '+min+'.').max(max,'Koordinat maksimal '+max+'.'));

const regionSchema=z.object({
 kode_dagri:text(5).transform(dagri),kode_bps:text(4),nama_dagri:text(100),nama_bps:text(100),
 level_wilayah:z.preprocess(value=>typeof value==='string'?value.trim().toUpperCase():value,z.enum(regionLevels,{error:'Pilih PROV, KAB, atau KOTA.'})),
 kode_provinsi_dagri:text(2,false),nama_region:text(50,false),longitude:coordinate(94,142),latitude:coordinate(-11.5,7),
}).strict().superRefine((value,ctx)=>{
 const province=value.level_wilayah==='PROV';
 const codeFormat=province?/^[1-9]\d$/:/^[1-9]\d{3}$/;
 for(const field of ['kode_dagri','kode_bps'] as const){
  if(!codeFormat.test(value[field]))ctx.addIssue({code:'custom',path:[field],message:province?'Kode provinsi harus berisi 2 digit.':'Kode kabupaten atau kota harus berisi 4 digit.'});
 }
 if(value.kode_provinsi_dagri&&value.kode_provinsi_dagri!==value.kode_dagri.slice(0,2))ctx.addIssue({code:'custom',path:['kode_provinsi_dagri'],message:'Dua digit awal kode Kemendagri harus sesuai provinsi induk.'});
 if(province&&!value.nama_region)ctx.addIssue({code:'custom',path:['nama_region'],message:'Isi kawasan atau pulau untuk provinsi.'});
 const {problem}=checkRegionEntry(value.kode_dagri,value.kode_bps,value.nama_dagri,value.nama_bps,value.level_wilayah);
 if(problem)ctx.addIssue({code:'custom',path:['kode_dagri'],message:problem});
});

type RegionInput=z.infer<typeof regionSchema>;
type DraftRow={rowNumber:number;data:unknown};
type Entry=RegionInput&{rowNumber:number;island:string;verified:boolean};
const requiredHeaders=regionTemplate.columns.filter(column=>!['kode_provinsi_dagri','nama_region'].includes(column));
const nameKey=(name:string)=>name.trim().replace(/\s+/g,' ').toLocaleUpperCase('id');

async function planRegions(client:Prisma.TransactionClient,input:DraftRow[]){
 const [regions,provinceDimensions,municipalityDimensions,aliases]=await Promise.all([
  client.region.findMany({select:{code:true,level:true,active:true}}),
  client.dimProvince.findMany(),client.dimMunicipality.findMany(),
  client.regionCode.findMany({where:{system:{in:['BPS','KEMENDAGRI']}},select:{system:true,code:true,regionCode:true}}),
 ]);
 const existingRegions=new Map(regions.map(region=>[region.code,region]));
 const existingProvinces=new Map(provinceDimensions.map(province=>[String(province.codeDagri),province]));
 const dimensions=new Map([...provinceDimensions,...municipalityDimensions].map(region=>[String(region.codeDagri),region]));
 const occupied=new Map<string,string>();
 function register(key:string,owner:string){
  const prior=occupied.get(key);
  occupied.set(key,prior && prior!==owner?'conflict':owner);
 }
 for(const alias of aliases)register(`${alias.system}:${alias.code}`,alias.regionCode);
 for(const [code,region] of dimensions){
  register(`KEMENDAGRI:${code}`,code);
  register(`BPS:${region.codeBps}`,code);
 }

 const parsed=input.map(row=>({row,result:regionSchema.safeParse(row.data)}));
 const codeCounts=new Map<string,number>();
 for(const {result} of parsed){
  if(result.success){
   for(const key of [`BPS:${result.data.kode_bps}`,`KEMENDAGRI:${result.data.kode_dagri}`])codeCounts.set(key,(codeCounts.get(key)??0)+1);
  }
 }
 const newProvinces=new Map<string,{bps:string;island:string}>();
 const entries:Entry[]=[];
 const counts={ready:0,exists:0,error:0};
 const rows:RegionEntryPreview['rows']=[];
 // A file can contain a new province and its districts in any order.
 for(const {result} of parsed){
  if(!result.success||result.data.level_wilayah!=='PROV')continue;
  const value=result.data;
  if(!existingRegions.has(value.kode_dagri)&&!occupied.has(`KEMENDAGRI:${value.kode_dagri}`)&&!occupied.has(`BPS:${value.kode_bps}`)&&codeCounts.get(`KEMENDAGRI:${value.kode_dagri}`)===1&&codeCounts.get(`BPS:${value.kode_bps}`)===1){
   newProvinces.set(value.kode_dagri,{bps:value.kode_bps,island:value.nama_region});
  }
 }
 for(const {row,result} of parsed){
  const raw=(row.data??{}) as Partial<Record<RegionEntryField,unknown>>;
  const status:RegionEntryPreview['rows'][number]={
   rowNumber:row.rowNumber,code:String(raw.kode_dagri??''),name:String(raw.nama_dagri??''),
   bps:String(raw.kode_bps??''),bpsName:String(raw.nama_bps??''),
   point:`Bujur ${raw.longitude??'—'} · Lintang ${raw.latitude??'—'}`,state:'error',messages:[],
  };
  if(!result.success){
   status.messages=result.error.issues.map(issue=>`${regionEntryLabels[issue.path[0] as RegionEntryField]??'Baris'} · ${issue.message}`);
  }else{
   const value=result.data,code=value.kode_dagri,bps=value.kode_bps;
   status.code=code;
   status.name=value.nama_dagri;
   const master=dimensions.get(code),region=existingRegions.get(code);
   const dagriOwner=occupied.get(`KEMENDAGRI:${code}`),bpsOwner=occupied.get(`BPS:${bps}`);
   if((codeCounts.get(`KEMENDAGRI:${code}`)??0)>1||(codeCounts.get(`BPS:${bps}`)??0)>1)status.messages.push('Kode Kemendagri atau BPS muncul lebih dari sekali di file.');
   if(!status.messages.length&&(master||region||dagriOwner||bpsOwner)){
    if(master&&region&&(!dagriOwner||dagriOwner===code)&&bpsOwner===code&&String(master.codeBps)===bps&&region.level===value.level_wilayah&&nameKey(master.nameDagri)===nameKey(value.nama_dagri)&&nameKey(master.nameBps)===nameKey(value.nama_bps)){
     status.state='exists';
     status.messages.push('Wilayah sudah terdaftar. Data dan koordinat lama akan dipertahankan.');
    }else status.messages.push(`Kode ${bpsOwner&&bpsOwner!==code?`BPS ${bps}`:`Kemendagri ${code}`} sudah terdaftar untuk data wilayah lain.`);
   }
   if(!status.messages.length){
    let island=value.nama_region;
    if(value.level_wilayah!=='PROV'){
     const parentCode=code.slice(0,2),parent=existingProvinces.get(parentCode),parentRegion=existingRegions.get(parentCode),newParent=newProvinces.get(parentCode);
     const existingParent=parent&&parent.active&&parentRegion?.active?{bps:String(parent.codeBps),island:parent.regionName}:null;
     const available=existingParent??newParent;
     if(!available)status.messages.push(`Provinsi induk ${parentCode} belum ada atau belum aktif. Tambahkan provinsinya terlebih dahulu atau sertakan di file ini.`);
     else if(bps.slice(0,2)!==available.bps)status.messages.push('Dua digit awal kode BPS tidak cocok dengan kode BPS provinsi induk.');
     else island=island||available.island;
    }
    if(!status.messages.length){
     status.state='ready';
     const {verified}=checkRegionEntry(code,bps,value.nama_dagri,value.nama_bps,value.level_wilayah);
     if(!verified)status.messages.push('Belum ada di acuan 2025. Wilayah dapat ditambahkan ke peta, tetapi belum bisa dipakai untuk validasi impor.');
     entries.push({...value,island,rowNumber:row.rowNumber,verified});
    }
   }
  }
  counts[status.state]++;
  rows.push(status);
 }
 return {rows,counts,entries};
}

function regionRows(file:ParsedFile){
 if(!file.rows?.length||!file.columns)throw new HttpError(422,'Pilih sheet yang berisi daftar wilayah.');
 const missing=requiredHeaders.filter(column=>!file.columns!.includes(column));
 if(missing.length)throw new HttpError(422,`Kolom wajib belum ada: ${missing.join(', ')}. Gunakan template Tambah Wilayah.`);
 return file.rows.map(row=>({...row,data:Object.fromEntries(regionTemplate.columns.map(column=>[column,row.data[column]??'']))}));
}

function fingerprint(sha:string,plan:Awaited<ReturnType<typeof planRegions>>){
 return createHash('sha256').update(JSON.stringify([sha,plan.rows,plan.entries])).digest('hex');
}

export async function previewRegionFile(file:ParsedFile):Promise<RegionEntryPreview>{
 const plan=await planRegions(db(),regionRows(file));
 const visible=plan.rows.length<=500?plan.rows:[...plan.rows.filter(row=>row.state==='error'),...plan.rows.filter(row=>row.state!=='error')].slice(0,500);
 return {fingerprint:fingerprint(file.sha256,plan),rows:visible,counts:plan.counts};
}

async function saveRegions(tx:Prisma.TransactionClient,entries:Entry[],actor:User,source:string,isFile:boolean){
 const provinceEntries=entries.filter(value=>value.level_wilayah==='PROV');
 const localityEntries=entries.filter(value=>value.level_wilayah!=='PROV');
 const dimension=(row:Entry)=>({codeDagri:Number(row.kode_dagri),codeBps:Number(row.kode_bps),nameDagri:row.nama_dagri,nameBps:row.nama_bps,regionName:row.island,level:row.level_wilayah});
 for(const group of [provinceEntries,localityEntries]){
  if(!group.length)continue;
  await tx.region.createMany({data:group.map(value=>({
   code:value.kode_dagri,name:value.nama_dagri,level:value.level_wilayah,provinceCode:value.kode_dagri.slice(0,2),
   parentCode:value.level_wilayah==='PROV'?null:value.kode_dagri.slice(0,2),island:value.island,longitude:value.longitude,latitude:value.latitude,
   sourceRow:isFile?value.rowNumber:null,metadata:{type:'master-entry',source},
  }))});
 }
 if(provinceEntries.length)await tx.dimProvince.createMany({data:provinceEntries.map(dimension)});
 if(localityEntries.length)await tx.dimMunicipality.createMany({data:localityEntries.map(row=>({
  ...dimension(row),codeDagriDotted:`${row.kode_dagri.slice(0,2)}.${row.kode_dagri.slice(2)}`,type:row.level_wilayah==='KAB'?1:2,
 }))});
 await tx.regionCode.createMany({data:entries.flatMap(row=>[
  {system:'KEMENDAGRI',code:row.kode_dagri,regionCode:row.kode_dagri,source,verified:row.verified},
  {system:'BPS',code:row.kode_bps,regionCode:row.kode_dagri,source,verified:row.verified},
 ])});
 await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.name,module:'regions',action:isFile?'REGIONS_IMPORTED':'REGION_CREATED',
  entity:isFile?'regions':entries[0].kode_dagri,after:auditJson({source,count:entries.length,regions:entries}),
 }});
 return {added:entries.length,codes:entries.map(region=>region.kode_dagri)};
}

export async function createRegion(input:unknown,actor:User){
 const value=regionSchema.parse(input);
 return db().$transaction(async tx=>{
  const plan=await planRegions(tx,[{rowNumber:1,data:value}]);
  if(!plan.entries.length)throw new HttpError(plan.counts.exists?409:422,plan.rows[0].messages.join(' '));
  return saveRegions(tx,plan.entries,actor,'Form Tambah Wilayah',false);
 });
}

export async function importRegions(file:ParsedFile,expected:string,actor:User){
 const input=regionRows(file);
 return db().$transaction(async tx=>{
  const plan=await planRegions(tx,input);
  if(fingerprint(file.sha256,plan)!==expected)throw new HttpError(409,'Berkas atau master wilayah berubah. Muat ulang pratinjau sebelum menyimpan.');
  if(plan.counts.error)throw new HttpError(422,'Perbaiki baris yang bermasalah sebelum menyimpan impor.');
  if(!plan.entries.length)throw new HttpError(422,'Tidak ada wilayah baru yang dapat ditambahkan.');
  return saveRegions(tx,plan.entries,actor,file.filename,true);
 },{timeout:120000});
}
