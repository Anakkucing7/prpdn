import 'server-only';
import type {ImportBatch,ImportRow} from '@/generated/prisma/client';
import {transferFields,type Finding,type ImportRegionLevel,type Mapping,type Normalized,type RegionCorrection,type TransferField,type TransferRow} from '@/lib/data-transfer';
import {db} from '../db';
import {geographyReferences,identity,lookupImportRegion,manualRegionChoices,masterProblem,matchImportRegion} from './import-rules';

const regionIssues=new Set(['REGION','REGION_NAME','LEVEL','REGION_PARENT','REGION_MASTER']);
const existingIssues=new Set(['DB_CONFLICT','DB_DUPLICATE']);
const fieldByCode:Record<string,TransferField>={
 REGION:'code',REGION_NAME:'code',REGION_PARENT:'code',LEVEL:'code',DUPLICATE:'code',DB_DUPLICATE:'code',
 YEAR:'year',PILLAR:'pillarId',INDICATOR:'indicator',REQUIRED:'indicator',UNIT:'unit',CATEGORY:'category',PERIOD:'period',
 NUMBER:'value',PRECISION:'value',RANGE:'value',IDSD_RANGE:'value',MISSING_VALUE:'value',ZERO:'value',
 INTEGER:'povertyLine',REQUIRED_VALUE:'value',DB_CONFLICT:'value',
};

const display=(value:unknown)=>value===null||value===undefined||value===''?'kosong':String(value);

function fieldForFinding(finding:Finding,row:TransferRow,mapping:Mapping,dataset:string):TransferField|undefined{
 if(finding.code==='REQUIRED_VALUE'){
  if(dataset==='poverty')return (['value','population','povertyLine'] as const).find(field=>display(row[mapping[field]??''])==='kosong')??'value';
  if(dataset==='rpjmd'&&display(row[mapping.value??''])!=='kosong')return 'endValue';
 }
 const legacyField=finding.message.split(':',1)[0];
 if(finding.field)return finding.field;
 if(['NUMBER','PRECISION','LENGTH'].includes(finding.code)&&Object.hasOwn(transferFields,legacyField))return legacyField as TransferField;
 return fieldByCode[finding.code];
}

function simpleMessage(finding:Finding,field:TransferField|undefined,raw:TransferRow,mapping:Mapping,dataset:string){
 const label=field?transferFields[field]:'Kolom ini';
 const value=field?display(raw[mapping[field]??'']):'kosong';
 switch(finding.code){
  case 'NUMBER':return `${label} di file tertulis “${value}”. Masukkan angka, misalnya 1,25. Gunakan angka tanpa pemisah ribuan.`;
  case 'PRECISION':return finding.severity==='ERROR'?`${label} terlalu besar. Isi paling banyak 14 digit sebelum tanda desimal.`:`${label} akan dibulatkan sampai 10 angka di belakang tanda desimal. Angka dari file tetap tercatat.`;
  case 'MISSING_VALUE':return `${label} di file kosong. Jika diterima, bagian ini tetap kosong di database.`;
  case 'REQUIRED_VALUE':return `${label} wajib diisi untuk dataset ini. Periksa angkanya di sumber data.`;
  case 'INTEGER':return 'Garis kemiskinan untuk kabupaten/kota harus berupa angka bulat dari 0 sampai 2.147.483.647.';
  case 'ZERO':return 'Nilai di file adalah 0. Pastikan sumber memang mencatat angka nol sebelum menerimanya.';
  case 'RANGE':return dataset==='poverty'?'Isi persentase antara 0 dan 100.':'Isi skor IDSD antara 0 dan 5.';
  case 'IDSD_RANGE':return 'Skor IDSD ini di bawah 1. Cocokkan kembali dengan angka di sumber.';
  case 'YEAR':return dataset==='rpjmd'?'Tahun kinerja RPJMD harus antara 2020 dan 2030.':`Tahun atau ID waktu “${value}” belum cocok dengan Master Tahun. Periksa tahun di file atau perbarui Master Tahun jika diperlukan.`;
  case 'PILLAR':return `Pilar “${value}” belum ditemukan. Periksa ID pilar di file.`;
  case 'INDICATOR':return `Indikator “${value}” belum ditemukan di data PRPDN. Periksa nama indikator di file.`;
  case 'REQUIRED':return 'Isi nama indikator RPJMD dari sumber data.';
  case 'UNIT':return `Satuan “${value}” berbeda dari satuan indikator yang tersimpan. Cocokkan dengan sumber data.`;
  case 'CATEGORY':return value==='kosong'?'Kategori di file kosong. Periksa apakah sumber menyediakan kategori.':`Kategori “${value}” belum ditemukan pada data PRPDN. Periksa ejaan atau kategori dari sumber.`;
  case 'PERIOD':return 'Pilih Maret atau September sesuai bulan pengukuran di sumber.';
  case 'LENGTH':return `${label} terlalu panjang. ${finding.message.match(/maksimum \d+ karakter/i)?.[0]?.replace(/^m/,'M')??'Periksa batas panjang kolom'}.`;
  case 'DUPLICATE':return 'Ada baris lain di file dengan identitas yang sama. Periksa wilayah, tahun, dan rincian indikator sebelum memilih baris yang benar.';
  default:return finding.message;
 }
}

export async function explainImportRows(batch:ImportBatch,rows:ImportRow[],sourceLevel?:ImportRegionLevel){
 const codeSystem=batch.codeSystem==='BPS'?'BPS':'KEMENDAGRI';
 const codeLabel=codeSystem==='BPS'?'BPS':'Kemendagri';
 const expectedLevel=['idsd-pillar','rpjmd'].includes(batch.dataset)?'PROV':sourceLevel;
 const mapping=batch.mapping as Mapping;
 const foundRows=rows.map(row=>({row,findings:row.findings as Finding[],raw:(row.corrected??row.original) as TransferRow,normalized:row.normalized as unknown as Normalized|null}));
 const currentKeys=foundRows.flatMap(({normalized,findings})=>normalized?.regionCode&&findings.some(finding=>existingIssues.has(finding.code))?[normalized]:[]);
 const [geography,stored,availableYears,peers]=await Promise.all([
  foundRows.some(({findings})=>findings.some(finding=>regionIssues.has(finding.code)))?geographyReferences():null,
  currentKeys.length?db().observation.findMany({
   where:{dataset:batch.dataset,regionCode:{in:[...new Set(currentKeys.flatMap(key=>key.regionCode?[key.regionCode]:[]))]},year:{in:[...new Set(currentKeys.map(key=>key.year))]}},
   select:{dataset:true,regionCode:true,sourceCode:true,year:true,value:true,endValue:true,pillarId:true,indicator:true,category:true,period:true,unit:true},
  }):[],
  batch.dataset!=='rpjmd'&&foundRows.some(({findings})=>findings.some(finding=>finding.code==='YEAR'))?db().dimTime.findMany({select:{id:true,year:true}}):[],
  foundRows.some(({findings})=>findings.some(f=>f.code==='DUPLICATE'))?db().importRow.findMany({
   where:{batchId:batch.id,decision:{not:'REJECT'}},select:{id:true,rowNumber:true,normalized:true},
  }):[],
 ]);
 const peersByKey=new Map<string,Array<Pick<ImportRow,'id'|'rowNumber'>>>();
 for(const peer of peers){
  if(!peer.normalized)continue;
  const key=identity(peer.normalized as unknown as Normalized);
  const group=peersByKey.get(key);
  if(group)group.push(peer);
  else peersByKey.set(key,[peer]);
 }
 const matches=new Map<string,Array<(typeof stored)[number]>>();
 for(const item of stored){
  const key=identity(item);
  const list=matches.get(key);
  if(list)list.push(item);
  else matches.set(key,[item]);
 }
 return foundRows.map(({row,findings,raw,normalized})=>{
  let regionCorrection:RegionCorrection|null=null;
  const regionError=findings.some(finding=>finding.severity==='ERROR'&&['REGION','REGION_NAME','LEVEL'].includes(finding.code));
  if(geography&&regionError){
   const candidate=matchImportRegion(raw,mapping,geography,codeSystem);
   if(candidate){
    const target=lookupImportRegion(candidate.targetCode,codeSystem,geography);
    const region=target?.region;
    const level=region?.level==='PROV'?'PROV':'KABKOTA';
    if(region?.active&&target?.dimension.active&&(!expectedLevel||level===expectedLevel))regionCorrection={code:candidate.targetCode,name:candidate.targetName,reason:candidate.reason};
   }
  }
  const regionChoices=geography&&regionError&&!regionCorrection
   ?manualRegionChoices(raw,mapping,geography,codeSystem,expectedLevel):[];
  const explainedFindings=findings.map(finding=>{
   const field=fieldForFinding(finding,raw,mapping,batch.dataset);
   let message=simpleMessage(finding,field,raw,mapping,batch.dataset);
   let hasRegionMatch=false;
   if(finding.code==='DUPLICATE'&&normalized?.regionCode){
    const other=peersByKey.get(identity(normalized))?.find(peer=>peer.id!==row.id);
    message=other
     ?`Data ini juga muncul di baris ${other.rowNumber}. Bandingkan kedua baris, lalu perbaiki atau tolak yang keliru.`
     :'Saat diunggah, data ini muncul dua kali. Sekarang tidak ada baris lain dengan identitas yang sama. Klik Periksa, lalu terima jika datanya benar.';
   }
   if(finding.code==='YEAR'&&mapping.year){
    const year=String(raw[mapping.year]??'').trim();
    if(availableYears.some(entry=>String(entry.id)===year||String(entry.year)===year))message=`Tahun atau ID waktu ${year} sekarang tersedia di database. Buka baris ini dan periksa ulang.`;
   }
   if(geography&&regionIssues.has(finding.code)){
    const code=String(raw[mapping.code??'']??'').trim();
    const name=display(raw[mapping.name??'']);
    const master=lookupImportRegion(code,codeSystem,geography);
    const problem=masterProblem(code,codeSystem,geography);
    if(problem)message=problem;
    else if(finding.code==='REGION_MASTER')message='Acuan wilayah berubah. Periksa kembali kode dan nama pada baris ini.';
    else if(finding.code==='REGION_NAME'||finding.code==='REGION'){
     message=master?`Kode ${codeLabel} ${code} di database adalah ${master.region.name}. Nama di file tertulis “${name}”.`:
      code?`Kode ${codeLabel} ${code} untuk “${name}” belum ditemukan di database.`:'Isi kode wilayah dari sumber data.';
     if(regionCorrection?.reason==='HISTORICAL'){
      message=`${regionCorrection.name} sudah terdaftar. Kode Kemendagri ${code} di file adalah kode lama. Kode sekarang ${regionCorrection.code}. Pilih “Kode lama dan salah ketik” untuk memperbaiki beberapa baris sekaligus.`;
      hasRegionMatch=true;
     }else if(regionCorrection){
      message+=` Saran dari master wilayah ${regionCorrection.name}, kode ${codeLabel} ${regionCorrection.code}.`;
      hasRegionMatch=true;
     }
     else if(regionChoices.length>1)message+=' Cocokkan dengan sumber, lalu pilih wilayah pemilik nilai ini.';
     else if(regionChoices.length)message+=' Periksa pasangan kode dan nama yang tersedia sebelum memilih.';
     else if(code)message+=' Pastikan kabupaten/kota atau provinsi pemilik nilai, lalu perbaiki kode dan nama di baris ini.';
    }else if(finding.code==='LEVEL'){
     message=master?`${master.region.name} di database tercatat sebagai ${master.region.level==='PROV'?'provinsi':master.region.level==='KOTA'?'kota':'kabupaten'}. Periksa apakah wilayah ini sesuai dengan tingkat wilayah pada dataset dan sheet.`:'Tingkat wilayah pada baris ini berbeda dari dataset. Periksa kode dan nama wilayah.';
    }else message='Provinsi induk untuk kode ini belum ditemukan di database. Periksa wilayah dan provinsi induknya.';
   }
   if(normalized&&existingIssues.has(finding.code)){
    const current=matches.get(identity(normalized))??[];
    if(current.length>1)message='Ada lebih dari satu data tersimpan untuk identitas ini. Tim kurasi perlu memeriksa data ganda sebelum baris bisa diterima.';
    else if(current.length===1&&finding.code==='DB_CONFLICT'){
     const old=current[0];
     message=`Data ${normalized.name} tahun ${normalized.year} sudah ada. Nilai di database ${display(old.value)} dan nilai di file ${display(normalized.value)}.`;
     if(old.category!==normalized.category)message+=` Kategori di database “${display(old.category)}” dan kategori di file “${display(normalized.category)}”.`;
     if(old.endValue?.toString()!==normalized.endValue&&normalized.endValue!==null)message+=` Nilai akhir di database ${display(old.endValue)} dan nilai akhir di file ${display(normalized.endValue)}.`;
     message+=' Pembaruan berlaku setelah batch disetujui.';
    }else message='Data yang sebelumnya ditemukan sudah berubah atau dihapus. Buka baris ini untuk memeriksa ulang sebelum menerimanya.';
   }
   return {...finding,field,hasRegionMatch,message};
  });
  return {...row,regionCorrection,regionChoices,findings:explainedFindings};
 });
}
