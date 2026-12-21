export const datasets = {idsd:'IDSD · skor total','idsd-pillar':'IDSD · skor pilar',kfd:'Kapasitas Fiskal Daerah',poverty:'Kemiskinan',eppd:'EPPD',rpjmd:'RPJMD'} as const;
export type TransferDataset=keyof typeof datasets;
export const transferFields={code:'Kode wilayah',name:'Nama wilayah',year:'Tahun / ID waktu',value:'Nilai',pillarId:'ID pilar',indicator:'Indikator RPJMD',unit:'Satuan',period:'Periode',category:'Kategori / tipe',endValue:'Nilai akhir',population:'Jumlah penduduk miskin (ribu)',povertyLine:'Garis kemiskinan (Rp)'} as const;
export type TransferField=keyof typeof transferFields;
export type Cell=string|number|null;
export type TransferRow=Record<string,Cell>;
export type Mapping=Partial<Record<TransferField,string>>;
export type ImportRegionLevel='PROV'|'KABKOTA';
export const curatedFactSources={
 fact_total_idsd_prov:{dataset:'idsd',level:'PROV',code:'id_provinsi',name:'nama_provinsi'},
 fact_skor_pilar_prov:{dataset:'idsd-pillar',level:'PROV',code:'id_provinsi',name:'nama_provinsi'},
 fact_kfd_prov:{dataset:'kfd',level:'PROV',code:'id_provinsi',name:'nama_provinsi_kfd'},
 fact_eppd_prov:{dataset:'eppd',level:'PROV',code:'id_provinsi_eppd',name:'nama_provinsi_eppd'},
 fact_kemiskinan_prov:{dataset:'poverty',level:'PROV',code:'id_provinsi_kemiskinan',name:'nama_provinsi_kemiskinan'},
 fact_rpjmd_prov:{dataset:'rpjmd',level:'PROV',code:'id_provinsi',name:'nama_provinsi'},
 fact_total_idsd_kabkota:{dataset:'idsd',level:'KABKOTA',code:'id_kabkota',name:'nama_kabkota'},
 fact_kfd_kabkota:{dataset:'kfd',level:'KABKOTA',code:'id_kabkota_kfd',name:'nama_kabkota_kfd'},
 fact_eppd_kabkota:{dataset:'eppd',level:'KABKOTA',code:'id_kabkota_eppd',name:'nama_kabkota_eppd'},
 fact_kemiskinan_kabkota:{dataset:'poverty',level:'KABKOTA',code:'id_kabkota',name:'nama_kabkota'},
} as const satisfies Record<string,{dataset:TransferDataset;level:ImportRegionLevel;code:string;name:string}>;
export const factValueColumns:Record<TransferDataset,string>={
 idsd:'skor_idsd_total','idsd-pillar':'skor_pilar',kfd:'rasio_kfd',poverty:'persentase_penduduk_miskin',eppd:'skor_eppd',rpjmd:'nilai_awal',
};
const sourceToken=(name:string)=>name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
function identifyFactName(name:string){
 const token=sourceToken(name.replace(/\.(csv|xlsx?|sql)$/i,'').replace(/\s+\(\d+\)$/,''));
 if(Object.hasOwn(curatedFactSources,token))return curatedFactSources[token as keyof typeof curatedFactSources];
 if(token==='fact_skor_pilar_kabkota')return {dataset:'idsd-pillar' as const,level:'KABKOTA' as const};
 const legacy=Object.entries(defaultSheets).find(([,sheet])=>sheet===token);
 return legacy?{dataset:legacy[0] as TransferDataset,level:undefined}:undefined;
}
export function identifyImportSource(filename:string,sheet:string,columns:string[]){
 const declared=identifyFactName(sheet)??identifyFactName(filename);
 const headers=new Set(columns.map(sourceToken));
 const candidates=(Object.keys(factValueColumns) as TransferDataset[]).filter(dataset=>headers.has(factValueColumns[dataset]));
 const inferred=candidates.length===1?candidates[0]:undefined;
 const dataset=declared?.dataset??inferred;
 const matchingFacts=Object.values(curatedFactSources).filter(fact=>fact.dataset===dataset&&headers.has(fact.code));
 const headerLevel=matchingFacts.find(fact=>fact.level==='KABKOTA')?.level??matchingFacts[0]?.level;
 const headerMismatch=!!declared&&((!!inferred&&declared.dataset!==inferred)||!!declared.level&&!!headerLevel&&declared.level!==headerLevel);
 return {dataset,level:declared?.level??headerLevel,headerMismatch};
}
export function defaultImportCodeSystem(dataset:TransferDataset,codeColumn?:string):'BPS'|'KEMENDAGRI'{
 const parts=sourceToken(codeColumn??'').split('_');
 if(parts.includes('bps'))return 'BPS';
 if(parts.includes('dagri')||parts.includes('kemendagri'))return 'KEMENDAGRI';
 return dataset==='poverty'?'BPS':'KEMENDAGRI';
}
export function datasetFields(dataset:TransferDataset):TransferField[]{return ['code','name','year','value',...(dataset==='idsd-pillar'?['pillarId' as const]:[]),...(dataset==='rpjmd'?['indicator','unit','category','endValue'] as const:[]),...(dataset==='poverty'?['period','population','povertyLine'] as const:[]),...(['kfd','eppd'].includes(dataset)?['category' as const]:[])];}
export function requiredFields(dataset:TransferDataset):TransferField[]{return ['code','year','value',...(dataset==='idsd-pillar'?['pillarId' as const]:[]),...(dataset==='rpjmd'?['indicator','endValue'] as const:[]),...(dataset==='poverty'?['period' as const]:[])];}
export const defaultSheets:Record<TransferDataset,string>={idsd:'fact_total_idsd','idsd-pillar':'fact_skor_pilar',kfd:'fact_kfd',poverty:'fact_kemiskinan',eppd:'fact_eppd',rpjmd:'fact_rpjmd_prov'};
export function suggestedMapping(columns:string[],dataset:TransferDataset,level?:ImportRegionLevel):Mapping{
 const facts=Object.values(curatedFactSources).filter(fact=>fact.dataset===dataset&&(!level||fact.level===level));
 const aliases:Record<TransferField,string[]>={
  code:['code','regionCode','id_wilayah','kode_wilayah',...facts.map(fact=>fact.code),'id__provinsi','kode_bps','kode_dagri','kode_dagri_titik'],
  name:['name','sourceName','nama_wilayah',...facts.map(fact=>fact.name),'nama_provinsi','nama_kabkota'],
  year:['year',dataset==='rpjmd'?'tahun_kinerja':'id_waktu','tahun'],
  value:['value',factValueColumns[dataset],'skor_idsd','skor','nilai'],
  pillarId:['pillarId','id_pilar'],indicator:['indicator','indikator_rpjmd'],unit:['unit','satuan'],
  period:['period','bulan'],category:['category','kategori_kfd','status_eppd','tipe'],
  endValue:['endValue','nilai_akhir'],population:['population','jumlah_penduduk_miskin'],povertyLine:['povertyLine','garis_kemiskinan'],
 };
 const byToken=new Map(columns.map(column=>[sourceToken(column),column]));
 return Object.fromEntries(datasetFields(dataset).flatMap(field=>{
  const found=aliases[field].map(alias=>byToken.get(sourceToken(alias))).find(Boolean);
  return found?[[field,found]]:[];
 }));
}
export type Finding={severity:'ERROR'|'WARNING';code:string;message:string;field?:TransferField;hasRegionMatch?:boolean};
export type Normalized={dataset:TransferDataset;code:string;regionCode:string|null;name:string;year:number;yearId:number|null;value:string|null;endValue:string|null;pillarId:number|null;indicator:string|null;unit:string|null;period:string|null;category:string|null;population:string|null;povertyLine:string|null};
export type RegionMatchReason='EXACT'|'NAME_TYPO'|'CODE_TYPO'|'HISTORICAL';
export const regionMatchReasonLabels:Record<RegionMatchReason,string>={
 EXACT:'Kode dan nama cocok dengan master wilayah.',
 HISTORICAL:'Nama dan kode lama cocok. Gunakan kode Kemendagri yang berlaku sekarang.',
 NAME_TYPO:'Kodenya cocok. Nama di file tampak salah ketik.',
 CODE_TYPO:'Namanya cocok. Kodenya tampak salah ketik dan kode dari file belum terdaftar.',
};
export type RegionCorrection={code:string;name:string;reason:RegionMatchReason};
export type RegionChoice={code:string;name:string;reason:'KEEP_NAME'|'KEEP_CODE'};
export const regionMatchModes=['SAFE','KEEP_NAME','KEEP_CODE'] as const;
export type RegionMatchMode=typeof regionMatchModes[number];
export const regionMatchLabels:Record<RegionMatchMode,string>={
 SAFE:'Kode lama dan salah ketik',
 KEEP_NAME:'Ikuti nama, perbaiki kode',
 KEEP_CODE:'Ikuti kode, perbaiki nama',
};
export type StagedRow={id:string;rowNumber:number;original:TransferRow;corrected:TransferRow|null;normalized:Normalized|null;findings:Finding[];regionCorrection?:RegionCorrection|null;regionChoices?:RegionChoice[];status:string;decision:string;reviewNote:string|null;reviewedBy:string|null;reviewedAt:string|null;version:number};
export const reviewDecisionFilters=['all','PENDING','ACCEPT','REJECT','IGNORE'] as const;
export type ReviewDecisionFilter=(typeof reviewDecisionFilters)[number];
export const reviewFindingFilters=['all','ERROR'] as const;
export type ReviewFindingFilter=(typeof reviewFindingFilters)[number];
export type BulkReviewResult={
 count:number;
 skipped:number;
 skippedExamples:{rowNumber:number;reason:string}[];
};
export type RegionMatchSuggestion={
 rowId:string;
 rowNumber:number;
 year:number;
 value:string|null;
 sourceCode:string;
 sourceName:string;
 matchedSystem:'BPS'|'KEMENDAGRI';
 reason?:RegionMatchReason|RegionChoice['reason'];
 targetCode:string;
 kemendagriCode:string;bpsCode:string;
 targetName:string;
 previousDecision:'PENDING'|'REJECT';
 decision:'ACCEPT'|'IGNORE';
 findings:Finding[];
};
export type RegionMatchPreview={mode:RegionMatchMode;version:number;fingerprint:string;codeSystem:'BPS'|'KEMENDAGRI';manualCount:number;master:{provinces:number;municipalities:number;unlinked:number;issues:{code:string;name:string;reason:string}[]};suggestions:RegionMatchSuggestion[]};
export type BatchSummary={id:string;filename:string;dataset:TransferDataset;sheet:string;changeMode:string;codeSystem:string;status:string;version:number;createdAt:string;approvedAt:string|null;approvedBy:string|null;creator:{name:string};replacementBatchId?:string|null;counts:{total:number;valid:number;warning:number;error:number;regionErrors?:number;accepted:number;rejected:number;pending:number;ignored:number;updates:number;inserts:number}};
export type BatchDetail=BatchSummary&{columns:string[];mapping:Mapping;sourceIssue:string|null;canManageDataset?:boolean;rows:StagedRow[];total:number;blockedTotal:number;reviewableTotal:number;page:number;size:number};
export const sqlColumns=['id','dataset','sourceSheet','sourceRow','sourceFile','sourceCode','regionCode','sourceName','year','period','pillarId','indicator','unit','value','endValue','category','raw','issues','metadata'] as const;
export const sqlPrefix=`INSERT INTO \`Observation\` (${sqlColumns.map(c=>`\`${c}\``).join(',')}) VALUES (`;
export const sqlHeader='-- PRPDN-DATA-V1';
