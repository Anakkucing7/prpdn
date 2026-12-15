import 'server-only';
import {createHash} from 'node:crypto';
import {Prisma} from '@/generated/prisma/client';
import {type TransferDataset,type TransferRow,type Mapping,type Normalized,type Finding,requiredFields,datasetFields} from '@/lib/data-transfer';
import {HttpError} from '../access';
import {db} from '../db';
type Client=Prisma.TransactionClient;
export async function references(client:Client=db(),dataset?:string){
 const [regions,regionCodes,years,dimensionYears,pillars,indicators,unmatched,provinceDimensions,municipalityDimensions]=await Promise.all([client.region.findMany({select:{code:true,name:true,level:true,provinceCode:true,metadata:true}}),client.regionCode.findMany({select:{system:true,code:true,regionCode:true,verified:true}}),client.year.findMany(),client.dimTime.findMany(),client.pillar.findMany(),client.indicator.findMany(),client.observation.findMany({where:{...(dataset?{dataset}:{})},select:{dataset:true,regionCode:true,sourceCode:true,sourceName:true,year:true,period:true,pillarId:true,indicator:true,unit:true,category:true,value:true,endValue:true,id:true}}),client.dimProvince.findMany({select:{codeBps:true,codeDagri:true,nameBps:true,nameDagri:true}}),client.dimMunicipality.findMany({select:{codeBps:true,codeDagri:true,nameBps:true,nameDagri:true}})]);
 type ReferenceObservation={id:string;dataset:string;regionCode:string|null;sourceCode:string|null;sourceName:string|null;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;category:string|null;value:unknown;endValue:unknown};
 const observations=[...unmatched] as unknown as ReferenceObservation[];
 const sourceNames=new Map<string,string>();
 for(const row of provinceDimensions){sourceNames.set(`BPS:${row.codeBps}`,row.nameBps);sourceNames.set(`KEMENDAGRI:${row.codeDagri}`,row.nameDagri);}
 for(const row of municipalityDimensions){sourceNames.set(`BPS:${row.codeBps}`,row.nameBps);sourceNames.set(`KEMENDAGRI:${row.codeDagri}`,row.nameDagri);}
 const knownYears=new Map<number,{id:number|null;year:number;sequence:number|null;sourceRow:number|null;provenance:string|null}>(years.map(y=>[y.year,{id:y.id,year:y.year,sequence:y.sequence,sourceRow:y.sourceRow,provenance:y.provenance}]));for(const y of dimensionYears)if(!knownYears.has(y.year))knownYears.set(y.year,{id:null,year:y.year,sequence:y.rpjmdYear,sourceRow:null,provenance:'dim_waktu'});
 const observationsByKey=new Map<string,ReferenceObservation[]>();for(const row of observations){const key=identity(row);observationsByKey.set(key,[...(observationsByKey.get(key)??[]),row]);}
 return {regions,regionCodes,years:[...knownYears.values()],pillars,indicators,observations,observationsByKey,sourceNames};
}
type References=Awaited<ReturnType<typeof references>>;
const text=(value:unknown)=>value===null||value===undefined?'':String(value).trim();
const canonicalName=(value:string)=>value.toLocaleUpperCase('id').replace(/^(PROVINSI |PEMERINTAH |KABUPATEN |KAB\. ?|KOTA )+/,'').replace(/[.]/g,'').replace(/\s+/g,' ').trim().replace(/^DKI JAKARTA$/,'DAERAH KHUSUS IBUKOTA JAKARTA').replace(/^DI YOGYAKARTA$/,'DAERAH ISTIMEWA YOGYAKARTA');
export function validateMapping(mapping:Mapping,columns:string[],dataset:TransferDataset){
 const selected=Object.values(mapping).filter(Boolean);
 if(Object.keys(mapping).some(k=>!datasetFields(dataset).includes(k as keyof Mapping))||selected.some(c=>!columns.includes(c))||new Set(selected).size!==selected.length||requiredFields(dataset).some(f=>!mapping[f]))throw new HttpError(422,'Petakan field wajib ke kolom sumber yang berbeda dan tersedia.');
}
export function identity(row:{dataset:string;code?:string;regionCode?:string|null;sourceCode?:string|null;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;category:string|null}){
 return createHash('sha256').update(JSON.stringify([row.dataset,row.regionCode??row.code??row.sourceCode,row.year,row.period,row.pillarId,row.indicator,row.unit,row.dataset==='rpjmd'?row.category:null])).digest('hex');
}
export function normalize(raw:TransferRow,mapping:Mapping,dataset:TransferDataset,refs:References,codeSystem:'BPS'|'KEMENDAGRI'='KEMENDAGRI'){
 const get=(field:keyof Mapping)=>text(raw[mapping[field]||'']);
 const findings:Finding[]=[];
 const issue=(severity:Finding['severity'],code:string,message:string)=>findings.push({severity,code,message});
 const numeric=(field:keyof Mapping,required=false)=>{
  const value=get(field);if(!value){if(required)issue('WARNING','MISSING_VALUE','Nilai kosong dipertahankan sebagai NULL; tinjau sebelum menerima.');return null;}
  if(!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)){issue('ERROR','NUMBER',`${field}: gunakan angka desimal tanpa pemisah ribuan.`);return null;}
  const decimal=new Prisma.Decimal(value.replace(',','.'));
  if(decimal.abs().gte('100000000000000')){issue('ERROR','PRECISION',`${field}: maksimum 14 digit bulat.`);return null;}
  if(decimal.decimalPlaces()>10){issue('WARNING','PRECISION',`${field}: dibulatkan ke 10 digit desimal sesuai presisi database; angka asli tetap disimpan.`);return decimal.toDecimalPlaces(10).toFixed();}
  return decimal.toFixed();
 };
 const code=get('code'),matched=refs.regionCodes.find(r=>r.system===codeSystem&&r.code===code),region=matched?refs.regions.find(r=>r.code===matched.regionCode):undefined;
 if(!region)issue('ERROR','REGION',`Kode ${codeSystem} tidak ditemukan pada tabel padanan terverifikasi. Nama tidak dipakai untuk menebak kode.`);
 if(matched&&!matched.verified)issue('WARNING','REGION_MAPPING','Padanan kode wilayah belum diverifikasi.');
 const sourceName=get('name');
 if(region&&sourceName){const metadata=region.metadata as Record<string,unknown>,authorityName=refs.sourceNames.get(`${codeSystem}:${code}`);if(!(authorityName?[authorityName]:[region.name,metadata.name]).some(n=>canonicalName(text(n))===canonicalName(sourceName)))issue('ERROR','REGION_NAME','Nama sumber berbeda dari nama pada acuan kode wilayah yang dipilih. Konfirmasikan lalu koreksi kode atau nama.');}
 if(region&&dataset==='rpjmd'&&region.level!=='PROV')issue('ERROR','LEVEL','Dataset RPJMD pada skema acuan hanya mendukung tingkat provinsi.');
 if(region&&dataset==='idsd-pillar'&&region.level!=='PROV')issue('ERROR','LEVEL','Skema kurasi hanya menyediakan tabel skor pilar IDSD untuk tingkat provinsi.');
 const yearText=get('year'),yearRef=refs.years.find(y=>String(y.year)===yearText||String(y.id)===yearText),parsedYear=Number(yearText),rpjmdYearAllowed=dataset==='rpjmd'&&Number.isInteger(parsedYear)&&parsedYear>=2020&&parsedYear<=2030,year=yearRef?.year??parsedYear;
 if(!/^\d{4}$/.test(String(year))||(!yearRef&&!rpjmdYearAllowed))issue('ERROR','YEAR',dataset==='rpjmd'?'Tahun kinerja RPJMD harus berada pada rentang 2020–2030.':'Tahun harus tersedia pada Master Tahun; tambahkan master sebelum import.');
 const value=numeric('value',true),endValue=numeric('endValue'),population=numeric('population'),povertyLine=numeric('povertyLine');
 if(dataset==='idsd-pillar'&&value===null)issue('ERROR','REQUIRED_VALUE','Skor pilar wajib terisi sesuai kamus data.');
 if(dataset==='rpjmd'&&(value===null||endValue===null))issue('ERROR','REQUIRED_VALUE','Nilai awal dan nilai akhir RPJMD wajib terisi sesuai kamus data.');
 if(dataset==='poverty'&&region?.level!=='PROV'&&(value===null||population===null||povertyLine===null))issue('ERROR','REQUIRED_VALUE','Data kemiskinan kabupaten/kota mewajibkan persentase, jumlah penduduk miskin, dan garis kemiskinan sesuai kamus data.');
 if(dataset==='poverty'&&region?.level!=='PROV'&&povertyLine!==null&&!Number.isInteger(Number(povertyLine)))issue('ERROR','INTEGER','Garis kemiskinan kabupaten/kota harus berupa bilangan bulat sesuai kamus data.');
 if(value!==null&&Number(value)===0)issue('WARNING','ZERO','Nilai nol dipertahankan; konfirmasikan maknanya dalam catatan tinjauan.');
 if(value!==null&&((['idsd','idsd-pillar'].includes(dataset)&&(Number(value)<0||Number(value)>5))||(dataset==='poverty'&&(Number(value)<0||Number(value)>100))))issue('ERROR','RANGE','Nilai di luar rentang dataset (IDSD 0–5; persentase 0–100).');
 if(value!==null&&dataset==='idsd'&&Number(value)>0&&Number(value)<1)issue('WARNING','IDSD_RANGE','Skor IDSD di bawah 1; periksa aturan sumber sebelum menerima.');
 const pillarId=dataset==='idsd-pillar'?Number(get('pillarId')):null;
 if(dataset==='idsd-pillar'&&!refs.pillars.some(p=>p.id===pillarId))issue('ERROR','PILLAR','ID pilar tidak ditemukan pada master.');
 const indicator=dataset==='rpjmd'?get('indicator')||null:null,unit=dataset==='rpjmd'?(get('unit')||null):dataset==='poverty'?'%':dataset==='kfd'?'rasio':'skor';
 const category=get('category')||null;
 if(dataset==='rpjmd'&&!indicator)issue('ERROR','REQUIRED','Indikator RPJMD wajib terisi. Satuan dan tipe boleh kosong sesuai kamus data.');
 if(dataset==='rpjmd'&&indicator&&!refs.indicators.some(i=>i.name===indicator)&&!refs.observations.some(o=>o.dataset===dataset&&o.indicator===indicator))issue('ERROR','INDICATOR','Indikator belum dikenal pada master atau seri RPJMD tersimpan.');
 if(dataset==='rpjmd'&&unit&& !refs.indicators.some(i=>i.name===indicator&&i.unit===unit)&&!refs.observations.some(o=>o.indicator===indicator&&o.unit===unit))issue('WARNING','UNIT','Satuan berbeda dari referensi indikator.');
 if(category&&!refs.observations.some(o=>o.dataset===dataset&&o.category===category))issue('WARNING','CATEGORY','Kategori/tipe belum ditemukan pada data tersimpan.');
 if(['kfd','eppd'].includes(dataset)&&!category)issue('WARNING','CATEGORY','Kategori belum terisi.');
 let period:string|null=null;
 if(dataset==='poverty'){period=['Maret','September'].find(p=>p.toLowerCase()===get('period').toLowerCase())??null;if(!period)issue('ERROR','PERIOD','Periode kemiskinan harus Maret atau September.');}
 const normalized:Normalized={dataset,code,regionCode:region?.code??null,name:sourceName||region?.name||'',year,yearId:yearRef?.id??null,value,endValue,pillarId,indicator,unit,period,category,population,povertyLine};
 for(const [field,max] of [['name',100],['indicator',50],['unit',50],['category',dataset==='rpjmd'?20:50],['period',20]] as const)if(text(normalized[field]).length>max)issue('ERROR','LENGTH',`${field}: maksimum ${max} karakter.`);
 const key=identity(normalized);
 const existingRows=refs.observationsByKey.get(key)??[];
 const same=(left:unknown,right:unknown)=>{
  if(left===null||left===undefined||right===null||right===undefined)return left==null&&right==null;
  try{return new Prisma.Decimal(String(left)).equals(new Prisma.Decimal(String(right)));}catch{return String(left)===String(right);}
 };
 const identical=existingRows.length===1&&(()=>{const old=existingRows[0];return old.sourceCode===normalized.code&&old.sourceName===normalized.name&&old.pillarId===normalized.pillarId&&old.indicator===normalized.indicator&&old.unit===normalized.unit&&old.period===normalized.period&&old.category===normalized.category&&same(old.value,normalized.value)&&same(old.endValue,normalized.endValue);})();
 if(existingRows.length>1)issue('ERROR','DB_DUPLICATE','Beberapa record tersimpan memiliki identitas yang sama. Rapikan record lama sebelum mengimpor perubahan ini.');
 else if(existingRows.length===1&&!identical){const old=existingRows[0],changes:string[]=[];if(!same(old.value,normalized.value))changes.push(`nilai ${old.value??'kosong'} → ${normalized.value??'kosong'}`);if(!same(old.endValue,normalized.endValue))changes.push(`nilai akhir ${old.endValue??'kosong'} → ${normalized.endValue??'kosong'}`);if(old.sourceName!==normalized.name)changes.push(`nama ${old.sourceName??'kosong'} → ${normalized.name||'kosong'}`);if(old.sourceCode!==normalized.code)changes.push(`kode sumber ${old.sourceCode??'kosong'} → ${normalized.code||'kosong'}`);if(old.pillarId!==normalized.pillarId)changes.push('pilar berubah');if(old.indicator!==normalized.indicator)changes.push('indikator berubah');if(old.unit!==normalized.unit)changes.push('satuan berubah');if(old.period!==normalized.period)changes.push('periode berubah');if(old.category!==normalized.category)changes.push('kategori berubah');issue('WARNING','DB_CONFLICT',`Identitas sudah ada. Perubahan: ${changes.join('; ')}. Jika diterima, data lama akan diperbarui setelah persetujuan Administrator atau Super Admin.`);}
 return {normalized,findings,key,identical};
}
