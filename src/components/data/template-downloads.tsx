'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui-patterns';
import { datasets, type TransferDataset, type ImportRegionLevel } from '@/lib/data-transfer';
import { factTemplates, templateFormats } from '@/lib/import-templates';

export function TemplateDownloads({dataset,sql}:{dataset?:TransferDataset;sql:boolean}) {
  const [level,setLevel] = useState<ImportRegionLevel>('PROV');
  const options = factTemplates.filter(spec => spec.dataset === dataset)
    .map(spec => ({value:spec.level,label:spec.level === 'PROV' ? 'Provinsi' : 'Kabupaten / kota'}));
  const chosen = options.some(o => o.value === level) ? level : 'PROV';
  const params = new URLSearchParams(dataset ? {kind:'fact',dataset,level:chosen} : {kind:'region'});
  const name = dataset ? datasets[dataset] : 'Wilayah';
  return <section className="template-downloads" aria-label="Template kosong">
    <div>
      <h3>Unduh template kosong</h3>
      <p className="muted-note">{name}{dataset && options.length === 1 && ' · Provinsi'}</p>
    </div>
    {options.length > 1 && <SelectField label="Tingkat wilayah untuk template" value={chosen}
      options={options} onValueChange={v=>setLevel(v as ImportRegionLevel)} />}
    <div className="workflow-actions">
      {templateFormats.map(format => <Button asChild key={format} variant="outline" size="sm">
        <a download href={'/api/admin/import-templates/?'+params.toString()+'&format='+format}>
          <Download aria-hidden="true" />{format === 'xlsx' ? 'Excel' : format.toUpperCase()}
        </a>
      </Button>)}
    </div>
    <p className="muted-note">Pertahankan nama kolom. {dataset && ('Acuan kode awal untuk data ini adalah '+(dataset==='poverty'?'BPS':'Kemendagri')+'. Sesuaikan dengan sumber saat impor. ')}Untuk SQL, ikuti petunjuk di dalam file dan isi satu INSERT per baris.{!sql && ' Hanya Super Admin yang dapat mengunggah SQL.'}</p>
  </section>;
}
