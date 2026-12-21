'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileSpreadsheet, MapPin } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { SelectField, StatusBadge } from '@/components/ui-patterns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, readApiResponse, RequestError } from '@/lib/api-client';
import { regionEntryLabels, type RegionEntryDraft, type RegionEntryField, type RegionEntryPreview } from '@/lib/region-entry';
import { TemplateDownloads } from './template-downloads';
import { Pagination } from './data-controls';

type Props = { provinces:{value:string;label:string}[]; sql:boolean; limits:{bytes:number;rows:number} };
type Saved = { added:number; codes:string[] };
type Upload = { sheets:string[]; sheet?:string; preview?:RegionEntryPreview };
const empty:RegionEntryDraft = {
  level_wilayah:'KAB', kode_provinsi_dagri:'', kode_dagri:'', kode_bps:'',
  nama_dagri:'', nama_bps:'', nama_region:'', longitude:'', latitude:'',
};
const endpoint = '/api/admin/region-entry/';
const pageSize = 10;

export default function RegionEntryPage({provinces,sql,limits}:Props) {
  const router = useRouter();
  const [draft,setDraft] = useState(empty);
  const [mode,setMode] = useState<'manual'|'file'>('manual');
  const [file,setFile] = useState<File|null>(null);
  const [upload,setUpload] = useState<Upload>();
  const [page,setPage] = useState(1);
  const [saved,setSaved] = useState<Saved>();
  const [error,setError] = useState('');
  const [fields,setFields] = useState<Record<string,string[]>>({});
  const [busy,setBusy] = useState('');
  const pending = useRef(false);
  const province = draft.level_wilayah === 'PROV';
  const preview = upload?.preview;

  function clearFeedback() {
    setError('');
    setFields({});
    setSaved(undefined);
  }
  function update(key:RegionEntryField,value:string) {
    clearFeedback();
    setDraft(current => ({...current,[key]:value,...(key === 'level_wilayah' && value === 'PROV' ? {kode_provinsi_dagri:''} : {})}));
  }
  function field(key:RegionEntryField,hint:string,maxLength:number,optional=false) {
    const coordinate = key === 'longitude' || key === 'latitude';
    return <label className="transfer-field">
      <span>{regionEntryLabels[key]}{optional && ' (opsional)'}</span>
      <Input name={key} required={!optional} value={draft[key]} maxLength={maxLength}
        inputMode={coordinate ? 'decimal' : key.startsWith('kode') ? 'numeric' : 'text'}
        disabled={!!busy} aria-invalid={!!fields[key]} onChange={e=>update(key,e.target.value)} />
      <small>{fields[key]?.length ? <span role="alert">{fields[key].join(' ')}</span> : hint}</small>
    </label>;
  }
  async function run(label:string,action:()=>Promise<Saved|undefined>) {
    if (pending.current) return;
    pending.current = true;
    clearFeedback();
    setBusy(label);
    try {
      const result = await action();
      if (result) {
        setSaved(result);
        setDraft(empty);
        setUpload(undefined);
        setFile(null);
        router.refresh();
      }
    } catch (e) {
      if (e instanceof RequestError) setFields(e.fields);
      setError(e instanceof TypeError ? 'Koneksi terputus. Periksa Data Wilayah sebelum mengirim ulang.' :
        e instanceof Error ? e.message : 'Data belum tersimpan. Coba kembali.');
    } finally {
      pending.current = false;
      setBusy('');
    }
  }
  function readFile(selected:File,sheet?:string,apply=false) {
    if (apply && (!preview || preview.counts.error || !preview.counts.ready)) return;
    void run(apply ? 'Menyimpan wilayah…' : 'Memeriksa semua baris…',async () => {
      const params = new URLSearchParams({kind:'file'});
      if (sheet) params.set('sheet',sheet);
      if (apply && preview) {
        params.set('apply','true');
        params.set('fingerprint',preview.fingerprint);
      } else {
        setPage(1);
        setUpload(current=>sheet && current ? {sheets:current.sheets,sheet} : undefined);
      }
      if (selected.size > limits.bytes) throw new Error('Berkas terlalu besar. Bagi data ke beberapa berkas.');
      const response = await fetch(endpoint+'?'+params.toString(),{
        method:'POST',headers:{'X-File-Name':encodeURIComponent(selected.name),'Content-Type':'application/octet-stream'},body:selected,
      });
      if (apply) return readApiResponse<Saved>(response);
      setUpload(await readApiResponse<Upload>(response));
    });
  }
  return <div className="data-page workflow-page region-entry">
    <PageHeader parent="Pengelolaan Data" title="Tambah Wilayah"
      description="Daftarkan kode Kemendagri dan BPS untuk wilayah yang sama. Koordinat menentukan posisi titik pada peta." />
    <section className="data-panel workflow-setup" aria-busy={!!busy}>
      <div className="data-panel-heading">
        <div className="segment-control" role="group" aria-label="Cara menambah wilayah">
          {(['manual','file'] as const).map(value=><button key={value} type="button" disabled={!!busy}
            aria-pressed={mode===value} onClick={()=>{if(mode!==value){clearFeedback();setMode(value);}}}>
            {value==='manual'?'Isi formulir':'Impor berkas'}
          </button>)}
        </div>
        <Link href="/admin/regions/">Lihat Data Wilayah</Link>
      </div>
      <div className="workflow-setup-body">
        {saved && <div className="workflow-result" role="status" tabIndex={-1} ref={node=>{node?.focus();}}>
          <StatusBadge tone="success">{saved.added.toLocaleString('id-ID')} wilayah tersimpan</StatusBadge>
          <p>Wilayah baru tampil sebagai titik sampai batas resminya tersedia.</p>
          <Button asChild variant="outline"><Link href={'/admin/regions/?code='+saved.codes[0]}><MapPin aria-hidden="true" />
            {saved.added===1?'Lihat di peta':'Lihat wilayah pertama di peta'}</Link></Button>
        </div>}
        {mode==='manual' && <form className="region-form" onSubmit={e=>{
          e.preventDefault();
          if (!province && !draft.kode_provinsi_dagri) {setError('Pilih provinsi induk terlebih dahulu.');return;}
          void run('Menyimpan wilayah…',()=>api<Saved>(endpoint,'POST',draft));
        }}>
          <h2>Identitas wilayah</h2>
          <div className="workflow-config region-hierarchy">
            <SelectField label="Tingkat wilayah" value={draft.level_wilayah} disabled={!!busy}
              onValueChange={v=>update('level_wilayah',v)} options={[{value:'PROV',label:'Provinsi'},{value:'KAB',label:'Kabupaten'},{value:'KOTA',label:'Kota'}]} />
            {!province && <div><SelectField label="Provinsi induk" value={draft.kode_provinsi_dagri||'none'} disabled={!!busy}
              onValueChange={v=>update('kode_provinsi_dagri',v==='none'?'':v)}
              options={[{value:'none',label:'Pilih provinsi'},...provinces]} />
              {fields.kode_provinsi_dagri && <small role="alert">{fields.kode_provinsi_dagri.join(' ')}</small>}</div>}
            {field('nama_region',province?'Masukkan nama kawasan atau pulau.':'Kosongkan untuk mengikuti provinsi induk.',50,!province)}
          </div>
          <div className="workflow-config">
            {field('kode_dagri',province?'2 digit kode provinsi.':'4 digit kode kabupaten atau kota.',5)}
            {field('kode_bps',province?'2 digit sesuai acuan BPS.':'4 digit sesuai acuan BPS.',4)}
            {field('nama_dagri','Gunakan nama lengkap sesuai Kemendagri.',100)}
            {field('nama_bps','Gunakan nama lengkap sesuai BPS.',100)}
          </div>
          <h2>Titik pada peta</h2>
          <div className="workflow-config">
            {field('longitude','Bujur timur 94 hingga 142. Contoh 106,8272.',20)}
            {field('latitude','Lintang -11,5 hingga 7. Contoh -6,1754 untuk lintang selatan.',20)}
          </div>
          <p className="muted-note">Pastikan kedua kode sesuai sumber resmi dan koordinat sudah benar. Wilayah baru langsung masuk ke master dan peta publik.</p>
          <Button type="submit" disabled={!!busy}>Simpan wilayah</Button>
        </form>}
        <TemplateDownloads sql={sql}/>
        {mode==='file' && <>
          <div className="workflow-upload">
            <FileSpreadsheet aria-hidden="true" />
            <div><h3>{file?.name||'Impor daftar wilayah'}</h3>
              <p>Isi level_wilayah dengan PROV untuk provinsi, KAB untuk kabupaten, atau KOTA untuk kota. Isi nama_region untuk provinsi. Untuk kabupaten atau kota, gunakan kode Kemendagri provinsi induk.</p>
              <p>Isi longitude dengan bujur timur dan latitude dengan lintang. Gunakan angka negatif untuk lintang selatan.</p>
              <p>CSV, Excel{sql?' atau SQL PRPDN':''} · Maksimal {(limits.bytes/1048576).toLocaleString('id-ID')} MB dan {limits.rows.toLocaleString('id-ID')} baris.</p>
              <div className="workflow-actions">
                <label className="workflow-file-button" aria-disabled={!!busy}>{file?'Ganti berkas':'Pilih berkas'}
                  <input type="file" disabled={!!busy} accept={sql?'.csv,.xls,.xlsx,.sql':'.csv,.xls,.xlsx'} onChange={e=>{
                    const selected=e.target.files?.[0]; e.target.value='';
                    if(selected){setFile(selected);readFile(selected);}
                  }}/>
                </label>
                {file && <Button variant="outline" disabled={!!busy} onClick={()=>readFile(file,upload?.sheet)}>Periksa ulang</Button>}
              </div>
            </div>
          </div>
          {file && upload && upload.sheets.length>1 && <SelectField label="Sheet wilayah" disabled={!!busy} value={upload.sheet||':none'}
            onValueChange={value=>readFile(file,value)} options={[{value:':none',label:'Pilih sheet',disabled:true},...upload.sheets.map(value=>({value,label:value}))]}/>}
          {file && preview && <div className="region-preview-list">
            <h2>Pratinjau impor</h2>
            <div className="workflow-actions">
              <StatusBadge tone="success">{preview.counts.ready} baru</StatusBadge>
              <StatusBadge>{preview.counts.exists} sudah ada, dilewati</StatusBadge>
              <StatusBadge tone={preview.counts.error?'error':'neutral'}>{preview.counts.error} perlu diperbaiki</StatusBadge>
            </div>
            {Object.values(preview.counts).reduce((a,b)=>a+b,0)>preview.rows.length && <p>Menampilkan {preview.rows.length} baris dengan prioritas pada kesalahan. Jumlah di atas mencakup seluruh berkas.</p>}
            <ol>
              {preview.rows.slice((page-1)*pageSize,page*pageSize).map(row=><li key={row.rowNumber}>
                <div><strong>Baris {row.rowNumber} · Kemendagri {row.code} {row.name}</strong>
                  <p>BPS {row.bps} {row.bpsName}</p><p className="muted-note">{row.point}</p></div>
                <span data-state={row.state}>{row.messages.join(' ')||'Siap ditambahkan'}</span>
              </li>)}
            </ol>
            <Pagination page={page} total={preview.rows.length} size={pageSize} onPage={setPage} />
            <p>{preview.counts.error?'Perbaiki baris yang ditandai di berkas, lalu unggah ulang. Belum ada data yang disimpan.':
              preview.counts.ready?'Pastikan kode sesuai sumber resmi. Setelah disimpan, titik wilayah baru muncul di peta publik.':'Semua wilayah sudah terdaftar.'}</p>
            <Button disabled={!!busy || !!preview.counts.error || !preview.counts.ready}
              onClick={()=>readFile(file,upload?.sheet,true)}>Simpan {preview.counts.ready} wilayah baru</Button>
          </div>}
        </>}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert" tabIndex={-1} ref={node=>{node?.focus();}} className="workflow-error">{error}</p>}
      </div>
    </section>
  </div>;
}
