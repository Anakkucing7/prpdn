import {curatedFactSources,factValueColumns,type ImportRegionLevel,type TransferDataset} from './data-transfer';

export const templateFormats=['csv','xlsx','sql'] as const;
export type TemplateFormat=(typeof templateFormats)[number];
export type TemplateSpec={sheet:string;columns:readonly string[];sqlHeader:string;sqlPrefix:string};

function template(sheet:string,columns:readonly string[],header:string):TemplateSpec{
 return {sheet,columns,sqlHeader:header,sqlPrefix:`INSERT INTO \`${sheet}\` (${columns.map(column=>`\`${column}\``).join(',')}) VALUES (`};
}

const extraColumns:Record<TransferDataset,readonly string[]>={
 idsd:[], 'idsd-pillar':['id_pilar'], kfd:['kategori_kfd'], eppd:['status_eppd'],
 poverty:['bulan','jumlah_penduduk_miskin','garis_kemiskinan'], rpjmd:['indikator_rpjmd','nilai_akhir','tipe','satuan'],
};

export const factTemplates=Object.entries(curatedFactSources).map(([sheet,fact])=>({
 ...template(sheet,[fact.dataset==='rpjmd'?'tahun_kinerja':'id_waktu',fact.code,fact.name,factValueColumns[fact.dataset],...extraColumns[fact.dataset]],`-- PRPDN-IMPORT-V1 ${sheet}`),
 dataset:fact.dataset,level:fact.level,
}));

export function factTemplate(dataset:TransferDataset,level:ImportRegionLevel){
 return factTemplates.find(spec=>spec.dataset===dataset&&spec.level===level);
}

export const regionTemplate=template('wilayah',[
 'kode_dagri','kode_bps','nama_dagri','nama_bps','level_wilayah','kode_provinsi_dagri','nama_region','longitude','latitude',
],'-- PRPDN-WILAYAH-V1');
