"use client";
import {useId,useRef,useState} from 'react';
import Link from 'next/link';
import {FileSpreadsheet,LoaderCircle} from 'lucide-react';
import {PageHeader} from '@/components/page-header';
import {Button} from '@/components/ui/button';
import {SelectField,StatusBadge} from '@/components/ui-patterns';
import {readApiResponse} from '@/lib/api-client';
import {datasets,datasetFields,requiredFields,transferFields,suggestedMapping,defaultSheets,identifyImportSource,defaultImportCodeSystem,type ImportRegionLevel,type TransferDataset,type Mapping,type TransferRow} from '@/lib/data-transfer';
import {TemplateDownloads} from './template-downloads';
import {BatchHistory} from './validation-workspace';
type Preview={sheets:string[];sheet?:string;columns?:string[];rows?:{rowNumber:number;data:TransferRow}[];total?:number;sql:boolean;sqlFormat?:'ledger'|'template'};

function formatPreviewValue(value: unknown) {
  if (value === null || value === '') return 'Kosong';

  return String(value);
}
export default function ImportPage({limits,sql}:{limits:{bytes:number;rows:number};sql:boolean}){
 const [dataset,setDataset]=useState<TransferDataset>('idsd'),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[sheet,setSheet]=useState(''),[mapping,setMapping]=useState<Mapping>({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[batch,setBatch]=useState<string|null>(null),[changeMode,setChangeMode]=useState<'REVIEW'|'ACCEPT_ALL'>('REVIEW'),[codeSystem,setCodeSystem]=useState<'BPS'|'KEMENDAGRI'>('KEMENDAGRI');
 const pending=useRef(false),helpId=useId();
 const [operation,setOperation]=useState<'preview'|'stage'>('preview');
 const legacySql=!!preview?.sql&&preview.sqlFormat!=='template';
 const source=file&&preview?.rows&&!legacySql?identifyImportSource(file.name,preview.sheet??'',preview.columns??[]):null;
 const sourceError=source?.headerMismatch?'Nama berkas atau sheet tidak sesuai dengan kolom atau tingkat wilayah sumber.':source?.dataset&&source.dataset!==dataset?`Pilih dataset ${datasets[source.dataset]} untuk berkas ini.`:null;
 const unsupportedLevel=source?.level==='KABKOTA'&&(dataset==='idsd-pillar'||dataset==='rpjmd');
 const mappedColumns=Object.values(mapping).filter(Boolean);
 const required=requiredFields(dataset);
 const missingFields=required.filter(field=>!mapping[field]);
 const duplicateColumns=mappedColumns.length!==new Set(mappedColumns).size;
 const mappingIssue=legacySql?null:missingFields.length?`Petakan kolom wajib: ${missingFields.map(field=>transferFields[field]).join(', ')}.`:duplicateColumns?'Setiap kolom sumber hanya boleh dipakai sekali.':null;
 function selectDataset(next:TransferDataset,columns:string[],level?:ImportRegionLevel){
  const nextMapping=suggestedMapping(columns,next,level);
  setDataset(next);
  setMapping(nextMapping);
  setCodeSystem(defaultImportCodeSystem(next,nextMapping.code));
 }
 async function upload(selected:File,selectedSheet?:string,stage=false){
  if(pending.current)return;
  if(stage&&(sourceError||unsupportedLevel||mappingIssue||!preview?.rows))return;
  setOperation(stage?'stage':'preview');
  if(selected.size>limits.bytes){setError(`Ukuran berkas melebihi batas ${(limits.bytes/1048576).toLocaleString('id-ID')} MB.`);return;}
  if(!stage&&selectedSheet){
   setSheet(selectedSheet);
   setPreview(current=>current?{sheets:current.sheets,sql:current.sql}:null);
  }
  pending.current=true;
  setBusy(true);setError('');
  try{
   const query=new URLSearchParams({dataset,...(selectedSheet?{sheet:selectedSheet}:{}),...(stage?{stage:'true',mode:changeMode,codeSystem}:{})});
   const headers=new Headers({'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(selected.name)});
   if(stage&&!legacySql){
    const headerMapping=JSON.stringify(mapping).replace(/[^\x20-\x7e]/g,character=>`\\u${character.charCodeAt(0).toString(16).padStart(4,'0')}`);
    headers.set('X-Column-Mapping',headerMapping);
   }
   const response=await fetch(`/api/admin/imports/upload/?${query}`,{method:'POST',headers,body:selected});
   if(stage){
    const result=await readApiResponse<{id:string}>(response);
    if(!result.id)throw new Error('Server belum mengembalikan nomor batch. Periksa riwayat sebelum mencoba lagi.');
    setBatch(result.id);setFile(null);setPreview(null);
   }
   else{
    const result=await readApiResponse<Preview>(response);
    setPreview(result);
    setSheet(result.sheet||'');
    const recognized=result.sql&&result.sqlFormat!=='template'?null:identifyImportSource(selected.name,result.sheet??'',result.columns??[]);
    selectDataset(recognized?.dataset??dataset,result.columns??[],recognized?.level);
   }
  }catch(e){setError(e instanceof TypeError?'Koneksi terputus. Periksa riwayat jika sedang menyimpan batch.':e instanceof Error?e.message:'Import gagal. Coba kembali.');}finally{pending.current=false;setBusy(false);}
 }
 return <div className="data-page workflow-page"><PageHeader title="Import Data" parent="Pengelolaan Data" description="Unggah spreadsheet, petakan kolom, lalu kirim baris untuk pemeriksaan sebelum disimpan sebagai data analitis."/>
  <ol className="workflow-steps" aria-label="Tahapan import">{['Pilih berkas','Preview & pemetaan','Tinjauan tersimpan','Persetujuan & penyimpanan'].map((label,i)=><li key={label} aria-current={(batch?2:preview?.rows?1:0)===i?'step':undefined}><span>{i+1}</span>{label}</li>)}</ol>
  {batch?<section className="data-panel workflow-result" role="status"><StatusBadge tone="success">Batch tersimpan</StatusBadge><h2>Batch import berhasil dibuat</h2><p>{changeMode==='ACCEPT_ALL'?'Baris identik akan dilewati otomatis. Baris yang berubah disiapkan untuk mengganti record lama setelah dikonfirmasi dan disetujui Administrator atau Super Admin.':'Baris sumber, hasil pemeriksaan, dan pemetaan tersimpan di database untuk ditinjau.'} Data analitis belum berubah. Periksa jumlah serta nilai lama dan baru di Validasi Data sebelum persetujuan akhir.</p><div className="workflow-actions"><Button asChild><Link href={`/admin/validation/?batch=${batch}`}>Buka Validasi Data</Link></Button><Button variant="outline" onClick={()=>setBatch(null)}>Import berkas lain</Button></div></section>:<section className="data-panel workflow-setup" aria-busy={busy}><div className="data-panel-heading"><div><h2>Konfigurasi import</h2><p>Nilai dan kode diambil dari file yang Anda unggah.</p></div><StatusBadge>Spreadsheet{sql?' / SQL PRPDN':''}</StatusBadge></div><div className="workflow-setup-body">
   <div className="workflow-config"><SelectField label="Dataset tujuan" value={dataset} disabled={busy} onValueChange={v=>selectDataset(v as TransferDataset,preview?.columns??[],source?.level)} options={Object.entries(datasets).map(([value,label])=>({value,label}))}/>{preview&&!preview.sql&&<SelectField label="Sheet sumber" value={sheet||'none'} disabled={busy} onValueChange={v=>{if(file&&v!=='none')void upload(file,v);}} options={[{value:'none',label:'Pilih sheet'},...preview.sheets.map(value=>({value,label:value===defaultSheets[dataset]?`${value} · sesuai dataset`:value}))]}/>}</div>
   <TemplateDownloads dataset={dataset} sql={sql} />
   <div className="workflow-upload" data-selected={!!file}><FileSpreadsheet aria-hidden="true"/><div><h3>{file?.name||'Pilih berkas data'}</h3><p id={helpId}>.xlsx, .xls, .csv{sql?', atau .sql format PRPDN (Super Admin)':''}. Batas server saat ini {(limits.bytes/1048576).toLocaleString('id-ID')} MB dan {limits.rows.toLocaleString('id-ID')} baris per sheet. File sumber tidak diubah.</p><div className="workflow-actions"><label className="workflow-file-button" aria-disabled={busy}>{file?'Ganti berkas':'Pilih berkas'}<input type="file" aria-label="Pilih berkas import" aria-describedby={helpId} accept={sql?'.xlsx,.xls,.csv,.sql':'.xlsx,.xls,.csv'} disabled={busy} onChange={e=>{const selected=e.target.files?.[0];e.target.value='';if(selected){setFile(selected);setPreview(null);setSheet('');setMapping({});void upload(selected);}}}/></label>{file&&<div className="workflow-file-status"><span>{file.size<1024?`${file.size} B`:`${(file.size/1024).toLocaleString('id-ID',{maximumFractionDigits:1})} KB`}</span><StatusBadge tone={error?'error':busy?'neutral':preview?.rows?'success':'neutral'}>{error?'Perlu diperiksa':busy?'Sedang diproses':preview?.rows?'Preview tersedia':'Berkas dipilih'}</StatusBadge></div>}</div></div></div>
   <p className="muted-note">Gunakan kode wilayah dari master. Kode yang tidak dikenal, konflik data, dan nilai kosong akan ditandai untuk tinjauan. Gunakan template atau hasil ekspor PRPDN untuk berkas SQL.</p>
  </div></section>}
  {busy&&<div role="status" className="workflow-processing"><LoaderCircle size={20} className="animate-spin" aria-hidden="true"/><div><strong>{operation==='stage'?'Menyimpan batch untuk tinjauan…':'Membaca berkas dan menyiapkan preview…'}</strong><p>Tunggu hingga proses selesai sebelum mengirim kembali.</p></div></div>}{error&&<div className="workflow-error" role="alert"><strong>Import belum dapat diproses</strong><p>{error}</p>{file&&file.size<=limits.bytes&&operation==='preview'&&<Button variant="link" onClick={()=>void upload(file,sheet||undefined)}>Coba baca ulang</Button>}</div>}
  {preview?.rows&&file&&<section className="data-panel"><div className="data-panel-heading"><div><h2>Preview & pemetaan kolom</h2><p>{preview.sheet} · hingga {preview.total?.toLocaleString('id-ID')} baris sumber · menampilkan {preview.rows.length} baris pertama</p></div></div>
   {!legacySql&&<div className="workflow-mapping">{datasetFields(dataset).map(field=><SelectField key={field} label={`${transferFields[field]}${requiredFields(dataset).includes(field)?' *':''}`} value={mapping[field]||'none'} disabled={busy} onValueChange={v=>{const column=v==='none'?'':v;setMapping({...mapping,[field]:column});if(field==='code')setCodeSystem(defaultImportCodeSystem(dataset,column));}} options={[{value:'none',label:'Tidak dipetakan'},...(preview.columns??[]).map(value=>({value,label:value}))]}/>)}<p className="muted-note">{requiredFields(dataset).filter(field=>mapping[field]).length} dari {requiredFields(dataset).length} kolom wajib dipetakan. Nilai sel kosong dipertahankan; angka 0 tidak diubah. Desimal memakai titik atau koma tanpa pemisah ribuan.</p></div>}
   {sourceError&&<p className="workflow-error" role="alert">{sourceError}</p>}
   {unsupportedLevel&&<p className="workflow-error" role="alert">Kamus data kurasi menyediakan tabel ini untuk tingkat provinsi. Pilih berkas provinsi.</p>}
   {mappingIssue&&<p className="workflow-context" role="status">{mappingIssue}</p>}
   <div className="workflow-config"><SelectField label="Sistem kode wilayah sumber" value={codeSystem} disabled={busy||legacySql} onValueChange={v=>setCodeSystem(v as 'BPS'|'KEMENDAGRI')} options={[{value:'BPS',label:'BPS'},{value:'KEMENDAGRI',label:'Kemendagri'}]}/><SelectField label="Tindakan perubahan" value={changeMode} disabled={busy} onValueChange={v=>setChangeMode(v as 'REVIEW'|'ACCEPT_ALL')} options={[{value:'REVIEW',label:'Tinjau perubahan · pilih baris yang diterima'},{value:'ACCEPT_ALL',label:'Terima seluruh perubahan · ganti data yang sama'}]}/></div><p className="muted-note">Pilih sistem kode pada sumber. Ekspor SQL PRPDN memakai kode Kemendagri yang sudah dipadankan. Kode yang tidak dikenal ditandai error. Data identik dilewati otomatis; nilai berbeda ditampilkan sebagai perubahan untuk diperiksa. Penyimpanan akhir meminta konfirmasi dan hanya dapat dilakukan Administrator atau Super Admin.</p><div className="table-scroll" tabIndex={0} role="region" aria-label="Preview isi file"><table className="data-table workflow-preview"><thead><tr><th scope="col">Baris</th>{(preview.columns??[]).map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{preview.rows.map(row=><tr key={row.rowNumber}><td>{row.rowNumber}</td>{(preview.columns??[]).map(c=><td key={c}>{formatPreviewValue(row.data[c])}</td>)}</tr>)}</tbody></table></div><div className="workflow-setup-body"><p className="muted-note">Batch staging menyimpan keputusan dan perubahan; data analitis ditulis dalam transaksi saat batch disetujui.</p><Button disabled={busy||!!sourceError||unsupportedLevel||!!mappingIssue} onClick={()=>void upload(file,sheet,true)}>{busy?'Sedang memproses…':changeMode==='ACCEPT_ALL'?'Terima seluruh perubahan':'Validasi & simpan untuk tinjauan'}</Button></div>
  </section>}
  <BatchHistory key={batch||'history'} workspace="import"/>
 </div>;
}
