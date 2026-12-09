import 'server-only';
import {z} from 'zod';
import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';
import {db} from '../db';
import {HttpError} from '../access';
import {datasets,sqlColumns,sqlHeader,sqlPrefix,type TransferDataset} from '@/lib/data-transfer';
import {datasetPermission,type Actor} from './imports';
import {auditJson} from './masters';
import {readFactRows} from './fact-read';

const querySchema=z.object({dataset:z.enum(Object.keys(datasets) as [TransferDataset,...TransferDataset[]]),format:z.enum(['csv','xlsx','pdf','sql']),year:z.string().regex(/^(all|missing|\d{4})$/).default('all'),level:z.enum(['all','PROV','KABKOTA']).default('all'),province:z.string().max(10).default('all'),region:z.string().max(10).default('all'),indicator:z.string().max(191).default('all'),pillar:z.string().regex(/^(all|\d+)$/).default('all'),period:z.string().max(30).default('all'),category:z.string().max(100).default('all'),sheet:z.string().max(80).default('all'),quality:z.enum(['all','notes','missing']).default('all'),q:z.string().max(100).default(''),sort:z.enum(['name','high','low','year']).default('name')}).strict();
const safeCell=(value:unknown)=>typeof value==='string'&&/^[\s]*[=+@-]/.test(value)&&! /^-?\d+(\.\d+)?$/.test(value)?`'${value}`:value;
export async function exportData(query:URLSearchParams,actor:Actor){
 const filters=querySchema.parse(Object.fromEntries(query));datasetPermission(actor,filters.dataset,'view');
 if(actor.roleId==='public-viewer')throw new HttpError(403,'Ekspor administratif tidak tersedia untuk akun publik.');
 if(filters.format==='sql'&&actor.roleId!=='super-admin')throw new HttpError(403,'Ekspor SQL hanya untuk Super Admin.');
 const limit=filters.format==='pdf'?2000:100000;
 const [facts,regions,pillars]=await Promise.all([readFactRows(filters.dataset),db().region.findMany({select:{code:true,name:true,level:true,provinceCode:true}}),db().dimPillarIdsd.findMany({select:{id:true,name:true}})]);
 const regionMap=new Map(regions.map(r=>[r.code,r])),pillarMap=new Map(pillars.map(p=>[p.id,p.name]));
 const matches=facts.filter(r=>{
  const region=r.regionCode?regionMap.get(r.regionCode):undefined,issueList=Array.isArray(r.issues)?r.issues:[];
  if(filters.year!=='all'&&(filters.year==='missing'?r.year!==null:r.year!==Number(filters.year)))return false;
  if(filters.level==='PROV'&&region?.level!=='PROV'||filters.level==='KABKOTA'&&region?.level==='PROV')return false;
  if(filters.province!=='all'&&(filters.province==='unmatched'?r.regionCode!==null:region?.provinceCode!==filters.province))return false;
  if(filters.region!=='all'&&r.regionCode!==filters.region)return false;
  if(filters.indicator!=='all'&&(filters.indicator==='missing'?r.indicator!==null:r.indicator!==filters.indicator))return false;
  if(filters.category!=='all'&&(filters.category==='missing'?r.category!==null:r.category!==filters.category))return false;
  if(filters.period!=='all'&&r.period!==filters.period||filters.sheet!=='all'&&r.sourceSheet!==filters.sheet||filters.pillar!=='all'&&r.pillarId!==Number(filters.pillar))return false;
  if(filters.quality==='missing'&&(filters.dataset==='rpjmd'?r.value!==null&&r.endValue!==null:r.value!==null))return false;
  if(filters.quality==='notes'&&issueList.length===0)return false;
  if(filters.q&&!`${r.sourceCode??''} ${r.sourceName} ${region?.name??''}`.toLocaleLowerCase('id').includes(filters.q.toLocaleLowerCase('id')))return false;
  return true;
 });
 const numeric=(v:unknown)=>v===null||v===undefined?null:Number(v);
 matches.sort((a,b)=>filters.sort==='high'?(numeric(b.value)??-Infinity)-(numeric(a.value)??-Infinity)||a.sourceName.localeCompare(b.sourceName,'id'):filters.sort==='low'?(numeric(a.value)??Infinity)-(numeric(b.value)??Infinity)||a.sourceName.localeCompare(b.sourceName,'id'):filters.sort==='year'?(b.year??-Infinity)-(a.year??-Infinity)||a.sourceName.localeCompare(b.sourceName,'id'):a.sourceName.localeCompare(b.sourceName,'id')||(a.year??Infinity)-(b.year??Infinity));
 const records=matches.slice(0,limit+1).map(r=>{const region=r.regionCode?regionMap.get(r.regionCode):undefined;return {...r,region:region?{name:region.name,level:region.level,provinceCode:region.provinceCode}:null,pillar:r.pillarId===null?null:{name:pillarMap.get(r.pillarId)??''}};});
 if(records.length>limit)throw new HttpError(422,`Ekspor ${filters.format.toUpperCase()} maksimal ${limit.toLocaleString('id-ID')} baris per permintaan. Persempit filter.`);
 const table=records.map(r=>({dataset:r.dataset,code:r.regionCode??r.sourceCode,name:r.sourceName,region_name:r.region?.name??null,level:r.region?.level??null,province:r.region?.provinceCode??null,year:r.year,period:r.period,pillarId:r.pillarId,pillar:r.pillar?.name??null,indicator:r.indicator,unit:r.unit,value:r.value===null?null:String(r.value),endValue:r.endValue===null?null:String(r.endValue),category:r.category,population:(r.raw as Record<string,unknown>).jumlah_penduduk_miskin??null,povertyLine:(r.raw as Record<string,unknown>).garis_kemiskinan??null,sourceSheet:r.sourceSheet,sourceRow:r.sourceRow,sourceFile:r.sourceFile}));
 let buffer:Buffer,mime:string;
 if(filters.format==='sql'){
  const encode=(value:unknown)=>value===null||value===undefined?'NULL':String(value)===''?"''":`CONVERT(0x${Buffer.from(String(value)).toString('hex')} USING utf8mb4)`;
  buffer=Buffer.from([sqlHeader,...records.map(r=>sqlPrefix+sqlColumns.map(c=>encode(['raw','issues','metadata'].includes(c)?JSON.stringify(r[c]):r[c])).join(',')+');')].join('\n'));
  mime='application/sql';
 }else if(filters.format==='pdf'){
  buffer=await new Promise<Buffer>((resolve,reject)=>{
   const doc=new PDFDocument({size:'A4',layout:'landscape',margin:36,bufferPages:true,info:{Title:`PRPDN - ${datasets[filters.dataset]}`,Author:'PRPDN'}}),chunks:Buffer[]=[];
   doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
   const stamp=new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'});
   doc.fillColor('#12354e').fontSize(20).text('PRPDN');doc.fontSize(14).text(datasets[filters.dataset]);
   doc.moveDown(.5).fillColor('#475569').fontSize(9).text(`Dibuat ${stamp} WIB | ${table.length} observasi | ${records.filter(r=>r.value!==null).length} nilai tersedia | ${new Set(records.flatMap(r=>r.regionCode?[r.regionCode]:[])).size} wilayah`);
   const context=Object.entries(filters).filter(([k,v])=>!['format','dataset'].includes(k)&&v!=='all'&&v!=='').map(([k,v])=>`${k}: ${v}`).join(' | ');
   doc.text(`Filter: ${context||'Seluruh data dataset'}`);doc.moveDown();
   doc.fillColor('#1e293b').fontSize(8);
   const columns=[64,162,72,181,100,191];
   doc.table({columnStyles:columns,defaultStyle:{border:0,padding:6},rowStyles:i=>i===0?{backgroundColor:'#e6edf3',font:{bold:true}}:{border:{bottom:0.5},borderColor:'#d7dfe8'},data:[['Kode','Wilayah','Tahun / periode','Indikator / satuan','Nilai / akhir','Kategori / sumber'],...table.map(r=>[r.code??'-',r.name,`${r.year??'-'}${r.period?` / ${r.period}`:''}`,`${r.indicator??r.pillar??datasets[filters.dataset]} / ${r.unit??'-'}`,`${r.value??'Tidak tersedia'}${r.endValue!==null?` / ${r.endValue}`:''}`,`${r.category??'-'}\n${r.sourceSheet}, baris ${r.sourceRow??'-'}`])]});
   doc.moveDown().fontSize(8).fillColor('#475569').text(`Sumber: ${[...new Set(records.map(r=>r.sourceFile))].join('; ')||'Tidak ada record sesuai filter'}. Nilai kosong bukan nol. Data diekspor dari database saat laporan dibuat.`);
   const pages=doc.bufferedPageRange();for(let i=0;i<pages.count;i++){doc.switchToPage(i);doc.fontSize(8).text(`PRPDN | ${i+1} / ${pages.count}`,36,doc.page.height-25,{lineBreak:false});}
   doc.end();
  });mime='application/pdf';
 }else{
  const clean=table.map(r=>Object.fromEntries(Object.entries(r).map(([key,value])=>[key,safeCell(value)])));
  const headers=['dataset','code','name','region_name','level','province','year','period','pillarId','pillar','indicator','unit','value','endValue','category','population','povertyLine','sourceSheet','sourceRow','sourceFile'];
  const sheet=XLSX.utils.json_to_sheet(clean,{header:headers});sheet['!cols']=headers.map(h=>({wch:['name','region_name','indicator','sourceFile'].includes(h)?36:18}));
  if(filters.format==='csv'){buffer=Buffer.from('\ufeff'+XLSX.utils.sheet_to_csv(sheet,{forceQuotes:true}));mime='text/csv; charset=utf-8';}
  else{const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,sheet,'Data PRPDN');buffer=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';}
 }
 await db().auditLog.create({data:{actorId:actor.id,actorName:actor.name,action:`EXPORT_${filters.format.toUpperCase()}`,module:filters.dataset==='idsd-pillar'?'idsd':filters.dataset,entity:filters.dataset,after:auditJson({filters,count:records.length})}});
 return {buffer,mime,filename:`prpdn-${filters.dataset}-${filters.year}.${filters.format}`};
}
