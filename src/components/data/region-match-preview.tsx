'use client';

import {useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from '@/components/ui/alert-dialog';
import {api,RequestError} from '@/lib/api-client';
import {regionMatchReasonLabels,type RegionMatchPreview as Preview} from '@/lib/data-transfer';
import {Pagination} from './data-controls';

const countFormat=new Intl.NumberFormat('id-ID');
const pageSize=25;

export function RegionMatchPreview({id,disabled,onApplied}:{id:string;disabled:boolean;onApplied:(count:number)=>void}){
 const [preview,setPreview]=useState<Preview|null>(null);
 const [selected,setSelected]=useState<Set<string>>(()=>new Set());
 const [page,setPage]=useState(1);
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [reloadRequired,setReloadRequired]=useState(false);
 const pending=useRef(false);
 const endpoint=`/api/admin/imports/${id}/region-matches/`;
 const rows=preview?.suggestions??[];
 const checked=rows.length>0&&selected.size===rows.length;
 const previouslyRejected=rows.filter(row=>row.previousDecision==='REJECT'&&selected.has(row.rowId)).length;

 async function load(){
  if(pending.current)return;
  pending.current=true;
  setBusy(true);
  setConfirm(false);
  setPreview(null);
  setSelected(new Set());
  setPage(1);
  setError('');
  setReloadRequired(false);
  try{
   setPreview(await api<Preview>(endpoint));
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
   const result=await api<{count:number}>(endpoint,'POST',{version:preview.version,fingerprint:preview.fingerprint,rowIds:[...selected]});
   setConfirm(false);
   setPreview(null);
   setSelected(new Set());
   onApplied(result.count);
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
    <h2 id="region-match-title" tabIndex={-1}>Cocokkan kode wilayah</h2>
    <p>Periksa usulan koreksi berdasarkan pasangan kode dan nama di master BPS dan Kemendagri.</p>
   </div>
   <Button id="region-match-open" type="button" variant="outline" disabled={disabled||busy} onClick={()=>void load()}>{busy&&!confirm?'Memuat…':preview?'Muat ulang pratinjau':'Pratinjau padanan'}</Button>
  </div>
  {!confirm&&error&&<p className="workflow-error" role="alert">{error}</p>}
  {preview&&<>
   <div className="workflow-actions workflow-bulk-toolbar">
    <p className="workflow-selection-count" role="status">{countFormat.format(rows.length)} usulan · {countFormat.format(preview.manualCount)} baris bermasalah perlu tinjauan manual</p>
    {preview.master&&<p className="workflow-selection-count">Acuan database mencakup {countFormat.format(preview.master.provinces)} provinsi dan {countFormat.format(preview.master.municipalities)} kabupaten/kota.{preview.master.unlinked>0&&` Ada ${countFormat.format(preview.master.unlinked)} wilayah yang padanannya perlu diperiksa tim kurasi.`}</p>}
    {rows.length>0&&<>
     <label><input type="checkbox" checked={checked} disabled={disabled||busy||reloadRequired}
      ref={input=>{if(input)input.indeterminate=selected.size>0&&!checked;}}
      onChange={event=>setSelected(event.target.checked?new Set(rows.map(row=>row.rowId)):new Set())}/>
      Pilih semua usulan di seluruh halaman
     </label>
     <Button type="button" disabled={disabled||busy||reloadRequired} onClick={()=>{
      if(!selected.size)setSelected(new Set(rows.map(row=>row.rowId)));
      setConfirm(true);
      setError('');
     }}>{selected.size?`Perbaiki ${countFormat.format(selected.size)} saran terpilih`:'Perbaiki semua saran'}</Button>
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
       <td>{row.targetName}<span className="table-secondary">{row.targetCode}{preview.codeSystem==='BPS'&&` · kode Kemendagri di database ${row.kemendagriCode}`}</span></td>
       <td>{row.value??'Kosong'}<span className="table-secondary">{row.decision==='IGNORE'?'Identik · akan dilewati':'Akan diterima'}</span>
        {row.reason&&<span className="table-secondary">{row.reason==='EXACT'?`Cocok dengan ${row.matchedSystem==='BPS'?'BPS':'Kemendagri'}.`:regionMatchReasonLabels[row.reason]}</span>}
        {row.previousDecision==='REJECT'&&<span className="table-secondary">Sebelumnya ditolak</span>}
        {row.findings.length>0&&<details><summary>{row.findings.length} peringatan</summary><ul>{row.findings.map((finding,index)=><li key={index}>{finding.message}</li>)}</ul></details>}
       </td>
      </tr>)}</tbody>
     </table>
    </div>
    <Pagination page={page} total={rows.length} size={pageSize} onPage={setPage}/>
   </>:<div className="data-empty"><h3>Belum ada padanan yang bisa diusulkan</h3><p>Gunakan tindakan Periksa pada baris validasi untuk meninjau temuan yang tersisa.</p></div>}
  </>}
  <AlertDialog open={confirm} onOpenChange={open=>{if(!busy)setConfirm(open);}}>
   <AlertDialogContent className="management-confirm" aria-busy={busy}>
    <AlertDialogHeader>
     <AlertDialogTitle>Perbaiki kode dan nama di {countFormat.format(selected.size)} baris?</AlertDialogTitle>
     <AlertDialogDescription>{previouslyRejected>0&&`${countFormat.format(previouslyRejected)} baris terpilih sebelumnya ditolak. `}Kode dan nama pada baris terpilih akan diperbaiki dan keputusan dicatat di batch. Data analitis baru berubah setelah persetujuan batch.</AlertDialogDescription>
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
