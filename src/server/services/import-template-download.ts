import 'server-only';
import * as XLSX from 'xlsx';
import type {TemplateFormat,TemplateSpec} from '@/lib/import-templates';

export function downloadImportTemplate(spec:TemplateSpec,format:TemplateFormat){
 const sheet=XLSX.utils.aoa_to_sheet([[...spec.columns]]);
 sheet['!cols']=spec.columns.map(column=>({wch:column.includes('nama')||column.includes('indikator')?31:Math.max(19,column.length+2)}));
 let content:Uint8Array<ArrayBuffer>|string,mime:string;
 if(format==='sql'){
  const placeholders=spec.columns.map(()=>'NULL').join(',');
  content=[spec.sqlHeader,'-- Gunakan file ini di halaman impor PRPDN.',
   '-- Salin baris INSERT di bawah dan hapus tanda -- di awal baris INSERT.',
   '-- Ganti NULL dengan nilai sesuai urutan kolom. Pakai tanda petik satu untuk teks dan titik untuk desimal.',
   '-- Untuk petik satu di dalam nama, tulis dua petik satu. Gunakan satu INSERT per baris data.',
   '-- Biarkan NULL untuk kolom opsional yang kosong.',`-- ${spec.sqlPrefix}${placeholders});`,'',
  ].join('\n');
  mime='application/sql; charset=utf-8';
 }else if(format==='csv'){
  content='\ufeff'+XLSX.utils.sheet_to_csv(sheet)+'\n';
  mime='text/csv; charset=utf-8';
 }else{
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,spec.sheet);
  content=new Uint8Array(XLSX.write(book,{type:'buffer',bookType:'xlsx'}));
  mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 }
 return new Response(content,{headers:{'Content-Type':mime,'Content-Disposition':`attachment; filename="${spec.sheet}.${format}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
