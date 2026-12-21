'use client';

import {useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from '@/components/ui/alert-dialog';
import {api,RequestError} from '@/lib/api-client';
import {regionMatchLabels,regionMatchModes,regionMatchReasonLabels,type RegionMatchMode,type RegionMatchPreview as Preview} from '@/lib/data-transfer';
import {Pagination} from './data-controls';
import release from '@/data/region-reference-release.json';

const countFormat=new Intl.NumberFormat('id-ID');
const pageSize=25;

const instructions:Record<RegionMatchMode,string>={
 SAFE:'Cocokkan kode lama, perbedaan acuan BPS dan Kemendagri, atau salah ketik ringan.',
 KEEP_NAME:'Jika nama di file benar, cari kode resminya dari master.',
 KEEP_CODE:'Jika kode di file benar, ambil nama resminya dari master.',
};

export function RegionMatchPreview({id,disabled,onApplied}:{id:string;disabled:boolean;onApplied:(count:number,pending:number)=>void}){
 const [preview,setPreview]=useState<Preview|null>(null);
 const [mode,setMode]=useState<RegionMatchMode>('SAFE');
 const [selected,setSelected]=useState<Set<string>>(()=>new Set());
 const [page,setPage]=useState(1);
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [reloadRequired,setReloadRequired]=useState(false);
 const pending=useRef(false);
 const endpoint=`/api/admin/imports/${id}/region-matches/`;
 const rows=preview?.suggestions??[];
 const undecided=rows.filter(row=>row.previousDecision==='PENDING');
 const checked=undecided.length>0&&undecided.every(row=>selected.has(row.rowId));
 const chosen=rows.filter(row=>selected.has(row.rowId));
 const previouslyRejected=chosen.filter(row=>row.previousDecision==='REJECT').length;
 const ignored=chosen.filter(row=>row.decision==='IGNORE').length;
 const warnings=chosen.filter(row=>row.findings.length>0).length;

 async function load(next:RegionMatchMode=mode){
  if(pending.current)return;
  pending.current=true;
  setMode(next);
  setBusy(true);
  setConfirm(false);
  setPreview(null);
  setSelected(new Set());
  setPage(1);
  setError('');
  setReloadRequired(false);
  try{
   const result=await api<Preview>(endpoint+'?mode='+next);
   if(result.mode!==next)throw new Error('Versi pratinjau berubah. Muat ulang halaman.');
   setPreview(result);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Pratinjau padanan gagal dimuat.');
  }finally{
   pending.current=false;
   setBusy(false);
  }
 }

 async function apply(){
  if(!preview||!selected.size||reloadRequired||pending.current)return;
  pending.current=true;
  setBusy(true);
  setError('');
  try{
   const result=await api<{count:number;pending:number}>(endpoint,'POST',{mode:preview.mode,version:preview.version,fingerprint:preview.fingerprint,rowIds:[...selected]});
   setConfirm(false);
   setPreview(null);
   setSelected(new Set());
   onApplied(result.count,result.pending);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Persetujuan padanan gagal disimpan.');
   setReloadRequired(cause instanceof RequestError&&[0,409,502,503,504].includes(cause.status));
  }finally{
   pending.current=false;
   setBusy(false);
  }
 }

 function selectRow(rowId:string,include:boolean){
  setSelected(current=>{
   const next=new Set(current);
   if(include)next.add(rowId);
   else next.delete(rowId);
   return next;
  });
 }

 return <section className="data-panel workflow-validation-panel" aria-labelledby="region-match-title" aria-busy={busy}>
  <div className="data-panel-heading">
   <div>
    <h2 id="region-match-title" tabIndex={-1}>Koreksi wilayah massal</h2>
    <p>Pilih acuan untuk melihat usulan di seluruh batch, termasuk halaman lain. Filter tabel di bawah tidak membatasi pratinjau ini. Mengganti acuan menghapus centang sebelumnya.</p>
   </div>
   {preview&&<Button type="button" variant="outline" disabled={disabled||busy} onClick={()=>{setPreview(null);setSelected(new Set());setError('');}}>Tutup pratinjau</Button>}
  </div>
  <div id="region-match-open" className="workflow-match-options" tabIndex={-1} role="group" aria-label="Pilih acuan koreksi massal">
   {regionMatchModes.map(option=><button type="button" key={option} disabled={disabled||busy}
    aria-controls="region-match-results"
    onClick={()=>{if(mode!==option||!preview||reloadRequired)void load(option);}}
    aria-pressed={mode===option&&(!!preview||busy)}>
    <strong>{regionMatchLabels[option]}</strong>
    <span>{instructions[option]}</span>
   </button>)}
  </div>
  {busy&&!confirm&&<p role="status" className="workflow-context">Memeriksa seluruh batch dan mencari data ganda…</p>}
  {!confirm&&error&&<p className="workflow-error" role="alert">{error}</p>}
  <div id="region-match-results">
  {preview&&<>
   <div className="workflow-actions workflow-bulk-toolbar">
    <p className="workflow-selection-count" role="status">{countFormat.format(rows.length)} usulan · {countFormat.format(preview.manualCount)} baris bermasalah di luar usulan ini</p>
    {mode!=='SAFE'&&<p className="workflow-match-note">Hanya konflik kode dan nama yang belum ditinjau. Periksa acuan pada berkas asli. Baris ganda dan baris dengan kesalahan lain dilewati.</p>}
    {preview.master&&<div className="workflow-match-note">
     <p>{preview.master.provinces} provinsi dan {preview.master.municipalities} kabupaten/kota cocok dengan <a href="https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_KABKOTA_AR/MapServer" target="_blank" rel="noopener noreferrer"><u>peta BIG edisi {release.bigEdition}</u></a>. Nama wilayah juga mengacu pada <a href={release.bpsDecisionUrl} target="_blank" rel="noopener noreferrer"><u>Keputusan Kepala BPS No. {release.bpsDecision}</u></a>.</p>
     <p>Untuk menghubungkan kedua sistem kode, kami memakai <a href="https://sig.bps.go.id/kode-relasi" target="_blank" rel="noopener noreferrer"><u>tabel padanan BPS Semester I 2025 dan Kemendagri 2025</u></a>. Terakhir diperiksa {new Date(release.checkedOn).toLocaleDateString('id-ID',{dateStyle:'long',timeZone:'Asia/Jakarta'})}.</p>
     {preview.master.unlinked>0&&<details>
      <summary>{preview.master.unlinked} wilayah tidak digunakan. Lihat penyebabnya</summary>
      <ul>{preview.master.issues?.map(issue=><li key={issue.code}>{issue.code} · {issue.name} — {issue.reason}</li>)}</ul>
     </details>}
    </div>}
    {rows.length>0&&<>
     {undecided.length>0&&<label><input type="checkbox" checked={checked} disabled={disabled||busy||reloadRequired}
      ref={input=>{if(input)input.indeterminate=selected.size>previouslyRejected&&!checked;}}
      onChange={event=>setSelected(event.target.checked?new Set([...selected,...undecided.map(row=>row.rowId)]):new Set(chosen.filter(row=>row.previousDecision==='REJECT').map(row=>row.rowId)))}/>
      Pilih semua yang belum ditinjau di seluruh halaman ({countFormat.format(undecided.length)})
     </label>}
     {rows.length!==undecided.length&&<span className="workflow-selection-count">Usulan yang sebelumnya ditolak hanya bisa dipilih per baris.</span>}
     <Button type="button" disabled={!selected.size||disabled||busy||reloadRequired} onClick={()=>{
      setConfirm(true);
      setError('');
     }}>Perbaiki pilihan ({countFormat.format(selected.size)})</Button>
     {selected.size>0&&<Button type="button" variant="ghost" disabled={busy||disabled} onClick={()=>setSelected(new Set())}>Hapus pilihan</Button>}
    </>}
   </div>
   {rows.length>0?<>
    <div key={page} className="table-scroll workflow-validation-scroll" tabIndex={0} role="region" aria-label="Pratinjau padanan wilayah">
     <table className="data-table workflow-region-match-table">
      <thead><tr>{['Pilih','Baris / tahun','Sebelum pemadanan',`Usulan ${preview.codeSystem==='BPS'?'BPS':'Kemendagri'}`,'Nilai / keputusan'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.slice((page-1)*pageSize,page*pageSize).map(row=><tr key={row.rowId} data-selected={selected.has(row.rowId)}>
       <td><input type="checkbox" aria-label={`Pilih usulan untuk baris ${row.rowNumber}`} checked={selected.has(row.rowId)} disabled={disabled||busy||reloadRequired} onChange={event=>selectRow(row.rowId,event.target.checked)}/></td>
       <td>{row.rowNumber}<span className="table-secondary">{row.year}</span></td>
       <td>{row.sourceName}<span className="table-secondary">{row.sourceCode}</span></td>
       <td>{row.targetName===row.sourceName?row.targetName:<strong className="workflow-match-change">{row.targetName}</strong>}
        <span className="table-secondary">{row.targetCode===row.sourceCode?row.targetCode:<strong className="workflow-match-change">{row.targetCode}</strong>}{preview.codeSystem==='BPS'?` · Kemendagri ${row.kemendagriCode}`:row.bpsCode&&` · BPS ${row.bpsCode}`}</span>
       </td>
       <td>{row.value??'Kosong'}<span className="table-secondary">{row.decision==='IGNORE'?'Identik · akan dilewati':'Akan diterima'}</span>
        {row.reason&&<span className="table-secondary">{row.reason==='KEEP_NAME'||row.reason==='KEEP_CODE'?regionMatchLabels[row.reason]:row.reason==='EXACT'?`Cocok dengan ${row.matchedSystem==='BPS'?'BPS':'Kemendagri'}.`:regionMatchReasonLabels[row.reason]}</span>}
        {row.previousDecision==='REJECT'&&<span className="table-secondary">Sebelumnya ditolak</span>}
        {row.findings.length>0&&<details><summary>{row.findings.length} peringatan</summary><ul>{row.findings.map((finding,index)=><li key={index}>{finding.message}</li>)}</ul></details>}
       </td>
      </tr>)}</tbody>
     </table>
    </div>
    <Pagination page={page} total={rows.length} size={pageSize} onPage={setPage}/>
   </>:<div className="data-empty"><h3>Tidak ada usulan untuk acuan ini</h3><p>Pilih acuan lain atau gunakan Periksa untuk meninjau baris yang tersisa.</p></div>}
  </>}
  </div>
  <AlertDialog open={confirm} onOpenChange={open=>{if(!busy)setConfirm(open);}}>
   <AlertDialogContent className="management-confirm" aria-busy={busy}>
    <AlertDialogHeader>
     <AlertDialogTitle>Perbaiki kode dan nama di {countFormat.format(selected.size)} baris?</AlertDialogTitle>
     <AlertDialogDescription>
      <strong>{regionMatchLabels[mode]}.</strong> {mode!=='SAFE'&&`Pastikan ${mode==='KEEP_NAME'?'nama':'kode'} di sumber benar untuk semua baris terpilih. `}
      {countFormat.format(selected.size-ignored)} akan diterima dan {countFormat.format(ignored)} identik akan dilewati.
      {warnings>0&&` Ada ${countFormat.format(warnings)} baris dengan peringatan.`}
      {previouslyRejected>0&&` ${countFormat.format(previouslyRejected)} baris sebelumnya ditolak.`}
      {' '}Data analitis baru berubah setelah persetujuan batch.
     </AlertDialogDescription>
    </AlertDialogHeader>
    {error&&<p className="workflow-error" role="alert">{error}</p>}
    <AlertDialogFooter>
     <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
     {reloadRequired?<Button type="button" onClick={()=>void load()}>Muat ulang pratinjau</Button>:<Button type="button" disabled={busy||disabled||!selected.size} onClick={()=>void apply()}>{busy?'Menyimpan…':'Simpan koreksi'}</Button>}
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
 </section>;
}
