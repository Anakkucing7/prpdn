"use client";
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Button} from '@/components/ui/button';
import {SelectField,StatusBadge} from '@/components/ui-patterns';
import {Input} from '@/components/ui/input';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel} from '@/components/ui/alert-dialog';
import {api,RequestError} from '@/lib/api-client';
import {datasets,transferFields,reviewDecisionFilters,regionMatchReasonLabels,type ReviewDecisionFilter,type ReviewFindingFilter,type BulkReviewResult,type BatchSummary,type BatchDetail,type StagedRow,type TransferField,type TransferRow,type Mapping} from '@/lib/data-transfer';
import {Pagination} from './data-controls';
import {RegionMatchPreview} from './region-match-preview';
import type {RegionChoice,RegionCorrection} from '@/lib/data-transfer';

const rowEditId=(id:string,field?:TransferField)=>`edit-import-${id}${field?`-${field}`:''}`;
function focusTarget(id:string){
 const target=document.getElementById(id);
 target?.focus({preventScroll:true});
 target?.scrollIntoView({block:'nearest'});
}

function RowFindings({row,mapping,onEdit,showMatch=false,showMaster=false,regionFilled=false}:{row:StagedRow;mapping:Mapping;onEdit?:(field?:TransferField)=>void;showMatch?:boolean;showMaster?:boolean;regionFilled?:boolean}){
 const findings=regionFilled?row.findings.filter(f=>!['REGION','REGION_NAME','LEVEL'].includes(f.code)):row.findings;
 if(regionFilled&&!findings.length)return null;
 return findings.length?<ul className="workflow-findings">{findings.map((finding,index)=>{
  const field=finding.field&&mapping[finding.field]?finding.field:undefined;
  const target=rowEditId(row.id,field);
  const regionLink=!['REGION','REGION_NAME','LEVEL'].includes(finding.code)?'Periksa kode dan nama wilayah':row.regionCorrection?'Lihat saran perbaikan':row.regionChoices?.length?'Pilih wilayah yang benar':'Periksa kode dan nama wilayah';
  const label=finding.code==='DUPLICATE'?'Periksa baris':field==='code'&&mapping.name?regionLink:field?`Periksa ${transferFields[field].toLocaleLowerCase('id-ID')}`:'Periksa baris';
  return <li key={index} data-severity={finding.severity}>
   <strong>{finding.severity==='ERROR'?'Kesalahan':'Peringatan'}</strong>
   <span>{finding.message}</span>
   {onEdit&&<a className="workflow-finding-link" href={`#${target}`} onClick={event=>{event.preventDefault();onEdit(field);}}>{label}</a>}
   {showMatch&&(finding.hasRegionMatch||(row.decision==='PENDING'&&row.regionChoices?.length===2&&field==='code'))&&<a className="workflow-finding-link" href="#region-match-open" onClick={event=>{event.preventDefault();focusTarget('region-match-open');}}>Ke koreksi wilayah massal</a>}
   {showMaster&&finding.code==='YEAR'&&<Link className="workflow-finding-link" href="/admin/years/">Buka Master Tahun</Link>}
   {showMaster&&finding.code==='INDICATOR'&&<Link className="workflow-finding-link" href="/admin/indicators/">Buka Master Indikator</Link>}
  </li>;
 })}</ul>:<p className="workflow-row-valid">Tidak ada temuan.</p>;
}
const dates=(value:string|null)=>value?new Date(value).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}):'—';
const needsBatchReload=(error:unknown)=>error instanceof RequestError&&[0,409,502,503,504].includes(error.status);
const decisions:Record<string,string>={PENDING:'Belum ditinjau',ACCEPT:'Diterima',REJECT:'Ditolak',IGNORE:'Identik · dilewati'};
const statuses:Record<string,string>={REVIEW:'Dalam tinjauan',READY:'Siap disetujui',COMPLETED:'Selesai',REJECTED:'Batch ditolak'};
function batchStatus(batch:BatchSummary){
 if(batch.status==='COMPLETED'&&batch.counts.rejected)return 'Selesai · sebagian ditolak';
 if(batch.replacementBatchId&&['REVIEW','READY'].includes(batch.status))return 'Ada batch pengganti';
 return statuses[batch.status]||batch.status;
}
type BatchHistoryResponse={rows:BatchSummary[];total:number;page:number;size:number};
export function BatchHistory({workspace}:{workspace:'import'|'validation'}){
 const [data,setData]=useState<BatchHistoryResponse|null>(null),[page,setPage]=useState(1),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;api<BatchHistoryResponse>(`/api/admin/imports/?workspace=${workspace}&page=${page}`).then(r=>{if(live){setData(r);setError('');}}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[workspace,page,refresh]);
 return <section className="data-panel workflow-history">
  <div className="data-panel-heading">
   <div><h2>Riwayat import</h2><p>Batch tersimpan di database · waktu WIB</p></div>
   <Button variant="outline" disabled={loading} onClick={()=>{setLoading(true);setRefresh(v=>v+1);}}>{loading?'Memuat…':'Muat ulang'}</Button>
  </div>
  {error?<p className="workflow-error" role="alert">{error}</p>:!data?<p className="workflow-context" role="status">Memuat riwayat…</p>:<>
   {data.rows.length?<div className="table-scroll workflow-history-scroll" tabIndex={0} role="region" aria-label="Riwayat import">
    <table className="data-table workflow-history-table" role="table">
     <colgroup>
      <col className="workflow-col-file"/><col className="workflow-col-owner"/><col className="workflow-col-total"/>
      <col className="workflow-col-counts"/><col className="workflow-col-status"/><col className="workflow-col-approval"/><col className="workflow-col-detail"/>
     </colgroup>
     <thead role="rowgroup"><tr role="row">
      {['Berkas / dataset','Pembuat / waktu','Baris','Diterima / ditolak / diabaikan','Status','Persetujuan','Detail'].map(label=><th key={label} scope="col" role="columnheader">{label}</th>)}
     </tr></thead>
     <tbody role="rowgroup">{data.rows.map(batch=><tr key={batch.id} role="row">
      <td role="cell" className="workflow-history-file"><strong className="table-primary">{batch.filename}</strong><span className="table-secondary">{datasets[batch.dataset]}</span></td>
      <td role="cell"><span className="workflow-history-label" aria-hidden="true">Pembuat / waktu</span>{batch.creator.name}<span className="table-secondary">{dates(batch.createdAt)}</span></td>
      <td role="cell" className="workflow-number"><span className="workflow-history-label" aria-hidden="true">Baris</span>{batch.counts.total}</td>
      <td role="cell" className="workflow-counts"><span className="workflow-history-label" aria-hidden="true">Diterima / ditolak / diabaikan</span>{batch.counts.accepted} / {batch.counts.rejected} / {batch.counts.ignored}</td>
      <td role="cell" className="workflow-status">
       <span className="workflow-history-label" aria-hidden="true">Status</span>
       <StatusBadge tone={batch.status==='COMPLETED'?(batch.counts.rejected?'warning':'success'):batch.status==='REJECTED'?'error':'neutral'}>
        {batchStatus(batch)}
       </StatusBadge>
       {!batch.replacementBatchId&&batch.status==='REVIEW'&&<span className="table-secondary">{batch.counts.pending} belum ditinjau</span>}
      </td>
      <td role="cell"><span className="workflow-history-label" aria-hidden="true">Persetujuan</span>{dates(batch.approvedAt)}<span className="table-secondary">{batch.approvedBy||'Belum disetujui'}</span></td>
      <td role="cell" className="workflow-history-detail">
       {batch.replacementBatchId&&<Button variant="link" asChild><Link href={`/admin/${workspace}/?batch=${batch.replacementBatchId}`}>Buka pengganti</Link></Button>}
       <Button variant="link" asChild><Link href={`/admin/${workspace}/?batch=${batch.id}`}>{batch.replacementBatchId?'Lihat batch lama':'Buka batch'}</Link></Button>
      </td>
     </tr>)}</tbody>
    </table>
   </div>:<div className="data-empty"><h3>Belum ada batch import</h3><p>Unggah berkas pada Import Data untuk memulai tinjauan.</p></div>}
   <Pagination page={data.page} total={data.total} size={data.size} onPage={value=>{if(!loading&&value!==page){setLoading(true);setPage(value);}}}/>
  </>}
 </section>;
}
function RowEditor({row,batch,initialField,onClose,onSaved,canReview,showMaster}:{row:StagedRow;batch:BatchDetail;initialField?:TransferField;onClose:()=>void;onSaved:()=>void;canReview:boolean;showMaster:boolean}){
 const [draft,setDraft]=useState<TransferRow>(row.corrected??row.original),[note,setNote]=useState(row.reviewNote||''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [reloadRequired,setReloadRequired]=useState(false);
 const [applied,setApplied]=useState<{choice:RegionChoice|RegionCorrection;previous:TransferRow;note:string}|null>(null);
 const editable=canReview&&row.decision!=='IGNORE'&&!reloadRequired;
 const {code:codeColumn,name:nameColumn}=batch.mapping;
 const choices=row.regionCorrection?[row.regionCorrection]:row.regionChoices??[];
 const showSuggestion=editable&&choices.length>0&&!!codeColumn&&!!nameColumn;
 const suggestionFilled=showSuggestion&&applied&&String(draft[codeColumn]??'')===applied.choice.code&&String(draft[nameColumn]??'')===applied.choice.name;
 const system=batch.codeSystem==='BPS'?'BPS':'Kemendagri';
 const correctionNote='Kode dan nama wilayah disesuaikan dengan master PRPDN.';
 const suggestionButtonId=`${rowEditId(row.id)}-suggestion`;
 const pending=useRef(false);
 function focusEditor(field?:TransferField){
  focusTarget(showSuggestion&&!suggestionFilled&&(field==='code'||field==='name')?suggestionButtonId:rowEditId(row.id,field));
 }
 function fillRegion(suggestion:RegionChoice|RegionCorrection){
  if(!showSuggestion||suggestionFilled||busy)return;
  setApplied({choice:suggestion,previous:draft,note});
  setDraft(current=>({...current,[codeColumn]:suggestion.code,[nameColumn]:suggestion.name}));
  if(!note.trim())setNote(correctionNote);
  setError('');
  focusTarget(suggestionButtonId);
 }
 function undoRegion(){
  if(!showSuggestion||!applied||busy)return;
  setDraft(current=>({...current,[codeColumn]:applied.previous[codeColumn],[nameColumn]:applied.previous[nameColumn]}));
  if(note===correctionNote)setNote(applied.note);
  setApplied(null);
  setError('');
  focusTarget(suggestionButtonId);
 }
 async function save(decision:string){if(!editable||pending.current)return;pending.current=true;setBusy(true);setError('');try{await api(`/api/admin/imports/${batch.id}/review/`,'PATCH',{batchVersion:batch.version,rowId:row.id,version:row.version,decision,reviewNote:note,...(JSON.stringify(draft)!==JSON.stringify(row.corrected??row.original)?{corrected:draft}:{})});onSaved();onClose();}catch(e){setError(e instanceof Error?e.message:'Penyimpanan gagal.');setReloadRequired(needsBatchReload(e));}finally{pending.current=false;setBusy(false);}}
 return <Sheet open onOpenChange={open=>{if(!open&&!busy)onClose();}}><SheetContent className="detail-sheet workflow-detail management-detail"
  onOpenAutoFocus={event=>{if(editable&&initialField){event.preventDefault();focusEditor(initialField);}}}
  onCloseAutoFocus={e=>{e.preventDefault();document.getElementById('validation-table-title')?.focus();}}><SheetHeader><SheetTitle>Baris {row.rowNumber}</SheetTitle><SheetDescription>{batch.filename} · {batch.sheet} · versi {row.version}</SheetDescription></SheetHeader><div className="detail-body"><StatusBadge>{decisions[row.decision]}</StatusBadge>{row.decision==='IGNORE'&&<p role="status">Nilai baris ini identik dengan data tersimpan, jadi dilewati otomatis dan tidak mengubah database.</p>}<RowFindings row={row} mapping={batch.mapping} onEdit={editable?focusEditor:undefined} showMaster={showMaster} regionFilled={!!suggestionFilled}/>
  <form id={rowEditId(row.id)} tabIndex={-1} className="workflow-edit" aria-busy={busy} onSubmit={e=>{e.preventDefault();void save('ACCEPT');}}>
   {showSuggestion&&<section id={suggestionButtonId} tabIndex={-1} className="workflow-edit-suggestion" aria-labelledby={`${suggestionButtonId}-title`}>
    <h3 id={`${suggestionButtonId}-title`}>{suggestionFilled?'Koreksi siap diperiksa':row.regionCorrection?'Saran dari master wilayah':'Wilayah mana yang benar?'}</h3>
    {suggestionFilled&&applied?<div className="workflow-region-option">
     <strong>{system} {applied.choice.code} · {applied.choice.name}</strong>
     <p role="status">Kode dan nama sudah diisi. Klik “Koreksi &amp; terima” untuk memeriksa ulang dan menyimpan keputusan.</p>
     <Button variant="outline" size="sm" disabled={busy} type="button" onClick={undoRegion}>Urungkan perbaikan</Button>
    </div>:<>
     <p>{row.regionCorrection?regionMatchReasonLabels[row.regionCorrection.reason]:
       'Cek wilayah pemilik nilai di sumber asli. Pilih pasangan yang sesuai atau edit sendiri di bawah.'}</p>
     {choices.map(choice=><div className="workflow-region-option" key={choice.code}>
       <strong>{system} {choice.code} · {choice.name}</strong>
       <Button type="button" size="sm" variant={row.regionCorrection?'default':'outline'} disabled={busy} onClick={()=>fillRegion(choice)}>
        {choice.reason==='KEEP_NAME'?'Ikuti nama, perbaiki kode':choice.reason==='KEEP_CODE'?'Ikuti kode, perbaiki nama':'Perbaiki kode dan nama'}
       </Button>
     </div>)}
    </>}
   </section>}
   {Object.entries(batch.mapping).filter(([,column])=>column).map(([field,column])=><label className="transfer-field" key={field}><span>{transferFields[field as TransferField]}</span><Input id={rowEditId(row.id,field as TransferField)} value={String(draft[column!]??'')} disabled={!editable||busy} onChange={e=>setDraft({...draft,[column!]:e.target.value})}/><small>Asli: {String(row.original[column!]??'Kosong')}</small></label>)}
   <label className="transfer-field"><span>Catatan tinjauan</span><textarea value={note} maxLength={2000} disabled={!editable||busy} onChange={e=>setNote(e.target.value)} rows={3}/><small>Wajib untuk koreksi, penolakan, atau nilai dengan peringatan.</small></label>
   {error&&<p className="workflow-error" role="alert">{error}</p>}{editable&&<div className="workflow-actions"><Button disabled={busy} type="submit">{busy?'Menyimpan…':suggestionFilled?'Koreksi & terima':'Terima / koreksi & terima'}</Button><Button disabled={busy} type="button" variant="outline" onClick={()=>void save('REJECT')}>Tolak baris</Button><Button disabled={busy} type="button" variant="ghost" onClick={()=>void save('PENDING')}>Kembalikan untuk tinjauan</Button></div>}
   {reloadRequired&&<Button type="button" onClick={()=>{onClose();onSaved();}}>Muat ulang batch</Button>}
  </form><details><summary>Nilai sumber dan hasil normalisasi</summary><pre className="transfer-json">{JSON.stringify({original:row.original,corrected:row.corrected,normalized:row.normalized,reviewedBy:row.reviewedBy,reviewedAt:row.reviewedAt},null,2)}</pre></details><Button variant="outline" disabled={busy} onClick={onClose}>Tutup detail</Button></div></SheetContent></Sheet>;
}
type ReviewSelection={scope:string;all:boolean;rows:Map<string,boolean>};
type WorkspaceAction='COMMIT'|'REJECT_BATCH'|'ACCEPT_ROWS'|'REJECT_ROWS';
const rowDecisionTones={PENDING:'warning',ACCEPT:'success',REJECT:'error',IGNORE:'neutral'} as const;
const emptySelection:ReviewSelection={scope:'',all:false,rows:new Map()};
const numberFormat=new Intl.NumberFormat('id-ID');
const hasRowError=(row:StagedRow)=>row.status==='ERROR'||row.findings.some(finding=>finding.severity==='ERROR');

type ValidationWorkspaceProps={id:string;review:boolean;approve:boolean;workspace?:'import'|'validation'};

export function ValidationWorkspace(props:ValidationWorkspaceProps){
 return <BatchReview key={props.id} {...props}/>;
}

function BatchReview({id,review,approve,workspace='validation'}:ValidationWorkspaceProps){
 const [loaded,setLoaded]=useState<{batch:BatchDetail;request:string}|null>(null);
 const [page,setPage]=useState(1);
 const [decision,setDecision]=useState<ReviewDecisionFilter>('all');
 const [finding,setFinding]=useState<ReviewFindingFilter>('all');
 const [error,setError]=useState('');
 const [refresh,setRefresh]=useState(0);
 const [selected,setSelected]=useState<{row:StagedRow;field?:TransferField}|null>(null);
 const [selection,setSelection]=useState<ReviewSelection>(emptySelection);
 const [action,setAction]=useState<WorkspaceAction|null>(null);
 const [actionConflict,setActionConflict]=useState(false);
 const [note,setNote]=useState('');
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState('');
 const [skippedReview,setSkippedReview]=useState<Pick<BulkReviewResult,'skipped'|'skippedExamples'>|null>(null);
 const pending=useRef(false);
 const resultRef=useRef<HTMLDivElement>(null);
 const focusResult=useRef(false);
 const detailUrl=`/api/admin/imports/${id}/?workspace=${workspace}&page=${page}&decision=${decision}&finding=${finding}`;
 const requestKey=`${detailUrl}#${refresh}`;
 const batch=loaded?.batch.id===id?loaded.batch:null;
 const loading=loaded?.request!==requestKey;
 const scope=batch?`${batch.id}:${batch.version}:${decision}:${finding}`:'';
 const activeSelection=selection.scope===scope?selection:emptySelection;
 const reviewableTotal=batch?.reviewableTotal??0;
 const selectedCount=activeSelection.all?Math.max(0,reviewableTotal-activeSelection.rows.size):activeSelection.rows.size;
 const manuallyBlocked=Array.from(activeSelection.rows.values()).filter(Boolean).length;
 const blockedCount=activeSelection.all?Math.max(0,(batch?.blockedTotal??0)-manuallyBlocked):manuallyBlocked;
 const acceptableCount=batch?.sourceIssue?0:Math.max(0,selectedCount-blockedCount);
 const isAllSelected=reviewableTotal>0&&selectedCount===reviewableTotal;
 const isOpen=!!batch&&['REVIEW','READY'].includes(batch.status);
 const canReview=isOpen&&review&&batch.canManageDataset!==false&&!batch.sourceIssue;
 const canApprove=isOpen&&approve&&batch.canManageDataset!==false;
 const canCommit=canApprove&&batch.status==='READY'&&!batch.sourceIssue&&batch.counts.pending===0&&(batch.counts.accepted>0||batch.counts.ignored>0);
 const canMatch=canReview&&canApprove&&(batch.counts.regionErrors??batch.counts.error)>0&&!!batch.mapping.code&&!!batch.mapping.name&&!batch.filename.toLowerCase().endsWith('.sql');
 const bulkAction=action==='ACCEPT_ROWS'||action==='REJECT_ROWS';
 const accepting=action==='ACCEPT_ROWS';
 const submittingDisabled=busy||loading;

 useEffect(()=>{
  let live=true;
  api<BatchDetail>(detailUrl)
   .then(result=>{if(live){setLoaded({batch:result,request:requestKey});setError('');}})
   .catch(cause=>{if(live)setError(cause instanceof Error?cause.message:'Batch gagal dimuat.');});
  return ()=>{live=false;};
 },[detailUrl,requestKey]);

 function toggleRow(row:StagedRow,checked:boolean){
  const rows=new Map(activeSelection.rows);
  if(checked!==activeSelection.all)rows.set(row.id,hasRowError(row));
  else rows.delete(row.id);
  setSelection({scope,all:activeSelection.all,rows});
 }

 function changeFinding(value:ReviewFindingFilter){
  setFinding(value);
  setPage(1);
  setSelection(emptySelection);
 }

 function showPendingRows(){
  setDecision('PENDING');
  changeFinding('all');
  const tableHeading=document.getElementById('validation-table-title');
  tableHeading?.scrollIntoView({block:'center'});
  tableHeading?.focus({preventScroll:true});
 }

 function openAction(nextAction:WorkspaceAction){
  setAction(nextAction);
  setActionConflict(false);
  setNote('');
  setError('');
  setFeedback('');
  setSkippedReview(null);
 }

 async function applyAction(){
  if(!batch||!action||loading||actionConflict||pending.current||(bulkAction&&!selectedCount))return;
  pending.current=true;
  setBusy(true);
  setError('');
  try{
   if(bulkAction){
    const ids=Array.from(activeSelection.rows.keys());
    const target=activeSelection.all?{allMatching:true,rowDecisionFilter:decision,rowFindingFilter:finding,excludedRowIds:ids}:{rowIds:ids};
    const result=await api<BulkReviewResult>(`/api/admin/imports/${id}/bulk-review/`,'POST',{
     ...target,batchVersion:batch.version,expectedCount:selectedCount,decision:accepting?'ACCEPT':'REJECT',
    });
    setFeedback(accepting&&!result.count?'Tidak ada baris yang dapat diterima.':`${numberFormat.format(result.count)} baris ${accepting?'diterima':'ditolak'}.`);
    if(result.skipped)setSkippedReview({skipped:result.skipped,skippedExamples:result.skippedExamples});
   }else{
    await api(`/api/admin/imports/${id}/finish/`,'POST',{version:batch.version,action:action==='COMMIT'?'COMMIT':'REJECT',note});
    setFeedback(action==='COMMIT'?'Batch disetujui dan data disimpan.':'Batch ditolak.');
   }
   focusResult.current=true;
   setAction(null);
   setSelection(emptySelection);
   setRefresh(value=>value+1);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Tindakan gagal. Coba lagi.');
   setActionConflict(needsBatchReload(cause));
  }finally{
   pending.current=false;
   setBusy(false);
  }
 }

 return <div className="data-page workflow-page workflow-workspace">
  <Button variant="link" asChild><Link href={`/admin/${workspace}/`}>Kembali ke riwayat</Link></Button>
  {error&&!action&&<div className="workflow-error" role="alert">{error}<Button variant="link" onClick={()=>{setError('');setRefresh(v=>v+1);}}>Muat ulang</Button></div>}
  {!batch?<p role="status" className="workflow-context">{error?'Batch belum tersedia.':'Memuat batch…'}</p>:<>
   {batch.sourceIssue&&<section className="workflow-confirm" aria-labelledby="batch-source-title">
    <div>
     <h2 id="batch-source-title">{batch.replacementBatchId?'Lanjutkan di batch pengganti':'Dataset batch perlu dikoreksi'}</h2>
     <p>{batch.replacementBatchId?'Batch lama terkunci karena berkas dimasukkan ke dataset yang keliru. Persetujuan dilakukan dari batch pengganti.':batch.sourceIssue}</p>
    </div>
    <div className="workflow-actions">
     <Button asChild><Link href={batch.replacementBatchId?`/admin/${workspace}/?batch=${batch.replacementBatchId}`:'/admin/import/'}>{batch.replacementBatchId?'Buka batch pengganti':'Unggah berkas yang sesuai'}</Link></Button>
     {canApprove&&<Button variant="outline" disabled={submittingDisabled} onClick={()=>openAction('REJECT_BATCH')}>Tolak batch lama</Button>}
    </div>
   </section>}
   <section className="data-panel workflow-result">
    <div className="workflow-badges"><StatusBadge tone={batch.status==='COMPLETED'?(batch.counts.rejected?'warning':'success'):batch.status==='REJECTED'?'error':'neutral'}>{batchStatus(batch)}</StatusBadge><span className="muted-note">Versi {batch.version}</span></div>
    <h2>{batch.filename}</h2>
    <p>{datasets[batch.dataset]} · kode {batch.codeSystem==='BPS'?'BPS':'Kemendagri'} · {batch.changeMode==='ACCEPT_ALL'?'terima seluruh perubahan':'tinjau perubahan'} · {batch.sheet} · {batch.creator.name} · {dates(batch.createdAt)} WIB</p>
    <p>{batch.counts.accepted} diterima · {batch.counts.ignored} identik dilewati · {batch.counts.rejected} ditolak{isOpen&&!batch.sourceIssue&&` · ${batch.counts.pending} belum ditinjau`}</p>
    {batch.status==='COMPLETED'&&<p>Penyimpanan selesai: {batch.counts.accepted} perubahan diterapkan; {batch.counts.ignored} baris identik dilewati. Data yang ditolak tidak ditulis.</p>}
   </section>
   <dl className="workflow-summary">{[['Total baris',batch.counts.total],['Tanpa temuan',batch.counts.valid],['Ada peringatan',batch.counts.warning],['Ada kesalahan',batch.counts.error]].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
   {canMatch&&<RegionMatchPreview key={batch.version} id={batch.id} disabled={submittingDisabled} onApplied={(count,pending)=>{
    setFeedback(`${numberFormat.format(count)} koreksi tersimpan di batch. ${pending?numberFormat.format(pending)+' baris belum ditinjau.':'Semua baris sudah ditinjau.'}`);
    setSkippedReview(null);
    setSelection(emptySelection);
    setRefresh(value=>value+1);
    document.getElementById('validation-table-title')?.focus();
   }}/>}
   <section className="data-panel workflow-validation-panel" aria-busy={loading&&!error}>
    <div className="data-panel-heading">
     <div><h2 id="validation-table-title" tabIndex={-1}>Baris validasi</h2><p>Temuan sumber, seperti nilai kosong, tetap tercatat setelah keputusan dibuat.</p></div>
     <SelectField label="Keputusan" value={decision} disabled={busy} onValueChange={value=>{
      setDecision(value as ReviewDecisionFilter);
      setPage(1);
      setSelection(emptySelection);
     }} options={reviewDecisionFilters.map(value=>({value,label:value==='all'?'Semua keputusan':decisions[value]}))}/>
     <SelectField label="Temuan sumber" value={finding} disabled={busy}
      onValueChange={value=>changeFinding(value as ReviewFindingFilter)}
      options={[{value:'all',label:'Semua temuan'},{value:'ERROR',label:'Ada kesalahan'}]}/>
    </div>
    {canReview&&<div className="workflow-actions workflow-bulk-toolbar">
     <label>
      <input type="checkbox" disabled={submittingDisabled||!reviewableTotal} checked={isAllSelected}
       ref={input=>{if(input)input.indeterminate=selectedCount>0&&!isAllSelected;}}
       onChange={event=>setSelection({scope,all:event.target.checked,rows:new Map()})}/>
      <span>Pilih semua hasil di seluruh halaman ({loading?'…':reviewableTotal.toLocaleString('id-ID')})</span>
     </label>
     <span className="workflow-selection-count" role="status">{selectedCount.toLocaleString('id-ID')} dipilih</span>
     <Button disabled={submittingDisabled||!acceptableCount} onClick={()=>openAction('ACCEPT_ROWS')}>Terima pilihan</Button>
     <Button variant="outline" disabled={submittingDisabled||!selectedCount} onClick={()=>openAction('REJECT_ROWS')}>Tolak pilihan</Button>
     {!loading&&!batch.sourceIssue&&blockedCount>0&&<div className="workflow-selection-warning">
      <p role="status">{acceptableCount>0?`${numberFormat.format(acceptableCount)} baris siap diperiksa. ${numberFormat.format(blockedCount)} baris dengan kesalahan akan dilewati.`:`Semua ${numberFormat.format(blockedCount)} baris terpilih memiliki kesalahan. Koreksi atau tolak baris tersebut.`}</p>
      {finding==='all'&&<Button variant="link" size="sm" disabled={busy} onClick={()=>changeFinding('ERROR')}>Lihat baris dengan kesalahan</Button>}
     </div>}
    </div>}
    {feedback&&<div ref={resultRef} className="workflow-result-focus" tabIndex={-1}>
     <p className="workflow-feedback" role="status">{feedback}</p>
    {skippedReview&&<div className="workflow-review-result">
     <p><strong>{skippedReview.skipped.toLocaleString('id-ID')} baris dilewati.</strong> Keputusan sebelumnya tetap berlaku sampai baris diperiksa kembali.</p>
     <ul>{skippedReview.skippedExamples.map(row=><li key={row.rowNumber}><strong>Baris {row.rowNumber}:</strong> {row.reason}</li>)}</ul>
     {skippedReview.skipped>skippedReview.skippedExamples.length&&<p>Ditampilkan {skippedReview.skippedExamples.length} contoh. Lihat kolom Temuan sumber untuk melanjutkan tinjauan.</p>}
     {batch.counts.pending>0&&decision!=='PENDING'&&<Button size="sm" variant="outline" disabled={submittingDisabled} onClick={()=>{setDecision('PENDING');changeFinding('all');}}>Tampilkan yang belum ditinjau</Button>}
    </div>}</div>}
    {batch.rows.length>0&&
     <div key={batch.page} className="table-scroll workflow-validation-scroll" tabIndex={0} role="region" aria-label="Baris validasi impor">
      <table className="data-table workflow-validation-table">
       <colgroup>
        {canReview&&<col className="workflow-col-select"/>}
        <col className="workflow-col-row"/>
        <col className="workflow-col-region"/>
        <col className="workflow-col-value"/>
        <col className="workflow-col-decision"/>
        <col/>
        <col className="workflow-col-action"/>
       </colgroup>
       <thead><tr>
        {canReview&&<th scope="col">Pilih</th>}
        {['Baris','Wilayah / tahun','Nilai','Keputusan','Temuan sumber','Tindakan'].map(label=><th key={label} scope="col">{label}</th>)}
       </tr></thead>
       <tbody>{batch.rows.map(row=>{
        const ignored=row.decision==='IGNORE';
        const checked=!ignored&&(activeSelection.all!==activeSelection.rows.has(row.id));
        return <tr key={row.id} data-selected={checked}>
         {canReview&&<td><input type="checkbox" aria-label={`Pilih baris ${row.rowNumber}`} checked={checked}
          disabled={ignored||submittingDisabled} onChange={event=>toggleRow(row,event.target.checked)}/></td>}
         <td className="workflow-row-number">{row.rowNumber}</td>
         <td className="workflow-region">{row.normalized?.name||row.normalized?.code||'Belum dikenali'}<span className="table-secondary">{row.normalized?.code} · {row.normalized?.year||'Tahun kosong'}</span></td>
         <td className="number-cell workflow-value">{row.normalized?.value??'Kosong'}</td>
         <td className="workflow-status"><StatusBadge tone={rowDecisionTones[row.decision as keyof typeof rowDecisionTones]??'neutral'}>{decisions[row.decision]??row.decision}</StatusBadge></td>
         <td className="workflow-issue"><RowFindings row={row} mapping={batch.mapping} onEdit={submittingDisabled?undefined:field=>setSelected({row,field})} showMatch={canMatch&&!submittingDisabled} showMaster={canApprove}/></td>
         <td><Button variant="link" disabled={submittingDisabled} onClick={()=>setSelected({row})} aria-label={`Periksa baris ${row.rowNumber}`}>Periksa</Button></td>
        </tr>;
       })}</tbody>
      </table>
     </div>}
    {!loading&&!batch.rows.length&&<div className="data-empty"><h3>Tidak ada baris yang cocok</h3><p>Ubah filter untuk menampilkan baris lain pada batch.</p></div>}
    <Pagination page={batch.page} total={batch.total} size={batch.size} onPage={value=>{if(!submittingDisabled)setPage(value);}}/>
   </section>
   {canApprove&&!batch.sourceIssue&&<section className="workflow-confirm" aria-labelledby="batch-approval-title">
    <div>
     <h2 id="batch-approval-title">Persetujuan batch</h2>
     <p id="batch-approval-note">{batch.counts.pending>0?`${numberFormat.format(batch.counts.pending)} baris masih menunggu keputusan. Koreksi atau tolak baris yang bermasalah sebelum menyetujui batch.`:canCommit?'Siap disetujui. Baris yang ditolak dan baris identik dilewati.':'Seluruh baris ditolak. Tolak batch atau tinjau kembali baris yang akan diterima.'}</p>
    </div>
    <div className="workflow-actions">
     {batch.counts.pending>0&&canReview&&<Button variant="outline" disabled={submittingDisabled} onClick={showPendingRows}>Lihat yang belum ditinjau</Button>}
     <Button aria-describedby="batch-approval-note" disabled={submittingDisabled||!canCommit} onClick={()=>openAction('COMMIT')}>Setujui &amp; simpan data</Button>
     <Button variant="outline" disabled={submittingDisabled} onClick={()=>openAction('REJECT_BATCH')}>Tolak batch</Button>
    </div>
   </section>}
   {selected&&<RowEditor key={`${selected.row.id}:${selected.row.version}`} row={selected.row} initialField={selected.field} batch={batch} canReview={canReview} showMaster={canApprove} onClose={()=>setSelected(null)} onSaved={()=>setRefresh(v=>v+1)}/>}
   <AlertDialog open={!!action} onOpenChange={open=>{if(!open&&!busy){setAction(null);setError('');}}}>
    <AlertDialogContent className="management-confirm" data-destructive={action==='REJECT_ROWS'||action==='REJECT_BATCH'} aria-busy={busy}
     onCloseAutoFocus={event=>{
      if(focusResult.current&&resultRef.current){event.preventDefault();resultRef.current.focus();}
      focusResult.current=false;
     }}>
     <AlertDialogHeader>
      <AlertDialogTitle>{accepting?`Periksa ${numberFormat.format(acceptableCount)} baris untuk diterima?`:bulkAction?`Tolak ${numberFormat.format(selectedCount)} baris terpilih?`:action==='COMMIT'?'Konfirmasi pembaruan data?':'Tolak batch ini?'}</AlertDialogTitle>
      <AlertDialogDescription>{accepting?'Baris yang lolos pemeriksaan akan diterima. Baris yang masih bermasalah dilewati dan ditampilkan setelah proses selesai. Data analitis baru berubah setelah batch disetujui.':bulkAction?'Baris terpilih akan ditolak.':action==='COMMIT'?`${batch.counts.updates} record lama akan diperbarui dan ${batch.counts.inserts} record baru ditambahkan. ${batch.counts.ignored} baris identik dilewati.`:'Batch ditutup dan penolakannya dicatat dalam audit.'}</AlertDialogDescription>
     </AlertDialogHeader>
     {!bulkAction&&<label className="transfer-field"><span>Catatan persetujuan {action==='REJECT_BATCH'?'*':''}</span><textarea rows={3} maxLength={2000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/></label>}
     {error&&<p role="alert" className="workflow-error">{error}</p>}
     {busy&&<p role="status">Sedang memproses keputusan. Hasil akan tampil setelah selesai.</p>}
     <AlertDialogFooter>
      <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
      {actionConflict&&<Button type="button" onClick={()=>{setAction(null);setError('');setSelection(emptySelection);setRefresh(value=>value+1);}}>Muat ulang batch</Button>}
      {!actionConflict&&<Button type="button" variant={action==='REJECT_ROWS'||action==='REJECT_BATCH'?'destructive':'default'} disabled={submittingDisabled||(accepting&&!acceptableCount)||(action==='REJECT_BATCH'&&!note.trim())} onClick={()=>void applyAction()}>
       {busy?'Memproses…':action==='COMMIT'?'Setujui & simpan':action==='REJECT_BATCH'?'Tolak batch':accepting?'Terima pilihan':'Tolak pilihan'}
      </Button>}
     </AlertDialogFooter>
    </AlertDialogContent>
   </AlertDialog>
  </>}
 </div>;
}
