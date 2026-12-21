import 'server-only';
import {createHash} from 'node:crypto';
import {Prisma} from '@/generated/prisma/client';
import {type TransferDataset,type TransferRow,type Mapping,type Normalized,type Finding,type ImportRegionLevel,type RegionChoice,type RegionMatchReason,requiredFields,datasetFields} from '@/lib/data-transfer';
import {HttpError} from '../access';
import {db} from '../db';
import {auditRegionMaster,bridgeBpsName,canonicalName,currentBpsName,historicalKemendagri,nameLevel,referenceOwner} from './region-master';
type Client=Prisma.TransactionClient;
export async function geographyReferences(client:Client=db()){
 const [regions,regionCodes,provinceDimensions,municipalityDimensions]=await Promise.all([
  client.region.findMany({select:{code:true,name:true,level:true,provinceCode:true,metadata:true,active:true}}),
  client.regionCode.findMany({where:{verified:true},select:{system:true,code:true,regionCode:true}}),
  client.dimProvince.findMany({select:{codeBps:true,codeDagri:true,nameBps:true,nameDagri:true,active:true,level:true}}),
  client.dimMunicipality.findMany({select:{codeBps:true,codeDagri:true,nameBps:true,nameDagri:true,active:true,level:true,type:true,codeDagriDotted:true}}),
 ]);
 const sourceRegions=new Map(regionCodes.map(row=>[`${row.system}:${row.code}`,row.regionCode]));
 const geoDimensions=new Map([...provinceDimensions,...municipalityDimensions].map(row=>[String(row.codeDagri),row]));
 const dimensionByBps=new Map([...geoDimensions].map(([code,row])=>[String(row.codeBps),code]));
 const byRegionCode=new Map(regions.map(region=>[region.code,region]));
 const master=auditRegionMaster(byRegionCode,geoDimensions,sourceRegions);
 return {regions,sourceRegions,geoDimensions,byRegionCode,dimensionByBps,master};
}
export async function references(client:Client=db(),dataset?:string){
 const [geography,years,dimensionYears,pillars,indicators,observations]=await Promise.all([
  geographyReferences(client),client.year.findMany(),client.dimTime.findMany(),client.dimPillarIdsd.findMany({select:{id:true}}),client.indicator.findMany(),
  client.observation.findMany({where:dataset?{dataset}:{},select:{dataset:true,regionCode:true,sourceCode:true,sourceName:true,year:true,period:true,pillarId:true,indicator:true,unit:true,category:true,value:true,endValue:true,id:true,raw:true}}),
 ]);
 const curatedYears=new Map(dimensionYears.map(row=>[row.year,row.id]));
 const knownYears=new Map<number,{id:number|null;year:number;sequence:number|null;sourceRow:number|null;provenance:string|null}>(years.map(y=>[y.year,{id:y.id,year:y.year,sequence:y.sequence,sourceRow:y.sourceRow,provenance:y.provenance}]));for(const y of dimensionYears)if(!knownYears.has(y.year))knownYears.set(y.year,{id:null,year:y.year,sequence:y.rpjmdYear,sourceRow:null,provenance:'dim_waktu'});
 const observationsByKey=new Map<string,typeof observations>();for(const row of observations){const key=identity(row);observationsByKey.set(key,[...(observationsByKey.get(key)??[]),row]);}
 return {...geography,curatedYears,years:[...knownYears.values()],pillars,indicators,observations,observationsByKey};
}
type References=Awaited<ReturnType<typeof references>>;
const text=(value:unknown)=>value===null||value===undefined?'':String(value).trim();
const normalizedCode=(code:string,system:'BPS'|'KEMENDAGRI')=>system==='KEMENDAGRI'&&/^\d{2}\.\d{2}$/.test(code)?code.replace('.',''):code.replace(/^(\d{2}|\d{4})[.,]0+$/,'$1');


type Geography=Awaited<ReturnType<typeof geographyReferences>>;
export function masterProblem(code:string,system:'BPS'|'KEMENDAGRI',refs:Geography){
 const key=normalizedCode(code,system);
 const owner=referenceOwner(system,key)??refs.sourceRegions.get(`${system}:${key}`)??(
  system==='BPS'?refs.dimensionByBps.get(key):refs.geoDimensions.has(key)?key:undefined
 );
 if(!owner)return null;
 const problem=refs.master.problems.get(owner);
 if(!problem&&referenceOwner(system,key)===owner)return null;
 return `Kode ${system==='BPS'?'BPS':'Kemendagri'} ${code} belum bisa dipakai. ${problem??'Padanan kode tidak sesuai acuan.'} Minta tim kurasi memeriksa Data Wilayah.`;
}
export function lookupImportRegion(code:string,system:'BPS'|'KEMENDAGRI',refs:Geography){
 const key=normalizedCode(code,system);
 const regionCode=refs.sourceRegions.get(`${system}:${key}`);
 if(!regionCode||!refs.master.usable.has(regionCode)||referenceOwner(system,key)!==regionCode)return null;
 const region=regionCode?refs.byRegionCode.get(regionCode):undefined;
 const dimension=regionCode?refs.geoDimensions.get(regionCode):undefined;
 return region&&dimension?{region,dimension}:null;
}

type RegionLookup=NonNullable<ReturnType<typeof lookupImportRegion>>;
function matchesRegionName(sourceName:string,region:RegionLookup['region'],dimension:RegionLookup['dimension']){
 const level=nameLevel(sourceName),name=canonicalName(sourceName);
 return !!name&&(!level||region.level===level)&&regionNames(region,dimension).includes(name);
}

const regionNames=(region:RegionLookup['region'],dimension:RegionLookup['dimension'])=>[
 region.name,dimension.nameBps,dimension.nameDagri,currentBpsName(String(dimension.codeBps)),bridgeBpsName(String(dimension.codeBps)),
].filter(Boolean).map(canonicalName);

function oneEditApart(first:string,second:string){
 if(first===second||Math.abs(first.length-second.length)>1)return false;
 const [shorter,longer]=first.length<=second.length?[first,second]:[second,first];
 let index=0;
 while(index<shorter.length&&shorter[index]===longer[index])index++;
 if(shorter.length!==longer.length)return shorter.slice(index)===longer.slice(index+1);
 return shorter.slice(index+1)===longer.slice(index+1)||(
  shorter[index]===longer[index+1]&&shorter[index+1]===longer[index]&&shorter.slice(index+2)===longer.slice(index+2)
 );
}

function typoRegion(sourceCode:string,sourceName:string,refs:Geography,codeSystem:'BPS'|'KEMENDAGRI',registered:RegionLookup|null){
 const name=canonicalName(sourceName),level=nameLevel(sourceName);
 if(name.length<4||name.length>100)return null;
 const exact:RegionLookup[]=[];
 const similar:RegionLookup[]=[];
 for(const region of refs.regions){
  const dimension=refs.geoDimensions.get(region.code);
  if(!dimension||(level&&region.level!==level))continue;
  const names=regionNames(region,dimension);
  if(names.includes(name))exact.push({region,dimension});
  else if(registered&&names.some(alias=>oneEditApart(name,alias)))similar.push({region,dimension});
 }
 if(registered){
  if(exact.length||similar.length!==1||similar[0].region.code!==registered.region.code)return null;
  return {found:registered,reason:'NAME_TYPO' as const};
 }
 // The conflicting code may intentionally identify another region if it exists in either system.
 if(exact.length!==1||(['BPS','KEMENDAGRI'] as const).some(system=>referenceOwner(system,normalizedCode(sourceCode,system))||masterProblem(sourceCode,system,refs)))return null;
 const found=exact[0];
 const targetCode=String(codeSystem==='BPS'?found.dimension.codeBps:found.dimension.codeDagri);
 const code=normalizedCode(sourceCode,codeSystem);
 return /^\d{1,5}$/.test(code)&&oneEditApart(code,targetCode)?{found,reason:'CODE_TYPO' as const}:null;
}

export function matchImportRegion(raw:TransferRow,mapping:Mapping,refs:Geography,codeSystem:'BPS'|'KEMENDAGRI'){
 if(!mapping.code||!mapping.name)return null;
 const sourceCode=text(raw[mapping.code]),sourceName=text(raw[mapping.name]);
 if(!sourceCode||!sourceName||masterProblem(sourceCode,codeSystem,refs))return null;
 const alternateSystem=codeSystem==='BPS'?'KEMENDAGRI':'BPS';
 const registered=lookupImportRegion(sourceCode,codeSystem,refs);
 const alternate=lookupImportRegion(sourceCode,alternateSystem,refs);
 const declaredMatch=registered&&matchesRegionName(sourceName,registered.region,registered.dimension)?registered:null;
 const alternateMatch=alternate&&matchesRegionName(sourceName,alternate.region,alternate.dimension)?alternate:null;
 if(declaredMatch&&alternateMatch&&declaredMatch.region.code!==alternateMatch.region.code)return null;

 const system=declaredMatch||!alternateMatch?codeSystem:alternateSystem;
 const exact=declaredMatch??alternateMatch;
 const previous=codeSystem==='KEMENDAGRI'&&!registered?historicalKemendagri(normalizedCode(sourceCode,codeSystem)):undefined;
 if(previous&&(!exact||exact.region.code===previous.current)){
  const target=lookupImportRegion(previous.current,'KEMENDAGRI',refs);
  if(!target||target.region.level!==nameLevel(previous.name)||canonicalName(sourceName)!==canonicalName(previous.name)||
   !matchesRegionName(sourceName,target.region,target.dimension))return null;
  // A bare name such as Sorong could refer to either the city or the regency.
  if(!nameLevel(sourceName)&&refs.regions.some(other=>{
   const dim=refs.geoDimensions.get(other.code);
   return other.code!==previous.current&&dim&&matchesRegionName(sourceName,other,dim);
  }))return null;
  const targetName=target.region.name,targetCode=previous.current;
  return {system:codeSystem,reason:'HISTORICAL' as const,targetCode,targetName,sourceCode,sourceName,
   corrected:{...raw,[mapping.code]:targetCode,[mapping.name]:targetName}};
 }
 const typo=exact?null:typoRegion(sourceCode,sourceName,refs,codeSystem,registered);
 const found=exact??typo?.found;
 if(!found||!refs.master.usable.has(found.region.code))return null;
 const targetCode=String(codeSystem==='BPS'?found.dimension.codeBps:found.dimension.codeDagri);
 const targetName=found.region.name;
 if(refs.sourceRegions.get(`${codeSystem}:${targetCode}`)!==found.region.code)return null;
 const reason:RegionMatchReason=typo?.reason??'EXACT';
 return {system,reason,targetCode,targetName,sourceCode,sourceName,corrected:{...raw,[mapping.code]:targetCode,[mapping.name]:targetName}};
}
// Conflicting identities require an explicit choice, even in a bulk review.
export function manualRegionChoices(raw:TransferRow,mapping:Mapping,refs:Geography,system:'BPS'|'KEMENDAGRI',level?:ImportRegionLevel):RegionChoice[]{
 if(!mapping.code||!mapping.name)return [];
 const sourceName=text(raw[mapping.name]),sourceCode=text(raw[mapping.code]);
 if(masterProblem(sourceCode,system,refs))return [];
 const byCode=lookupImportRegion(sourceCode,system,refs);
 const choices:RegionChoice[]=[];
 function option(found:RegionLookup,reason:RegionChoice['reason']){
  const {region,dimension}=found;
  if(!region.active||!dimension.active||(level&&level!==(region.level==='PROV'?'PROV':'KABKOTA')))return;
  const code=String(system==='BPS'?dimension.codeBps:dimension.codeDagri);
  if(lookupImportRegion(code,system,refs)?.region.code!==region.code||choices.some(item=>item.code===code))return;
  choices.push({code,name:region.name,reason});
 }
 if(sourceName){
  const named:RegionLookup[]=[];
  for(const region of refs.regions){
   const dimension=refs.geoDimensions.get(region.code);
   if(dimension&&matchesRegionName(sourceName,region,dimension))named.push({region,dimension});
  }
  if(named.length===1)option(named[0],'KEEP_NAME');
 }
 if(byCode)option(byCode,'KEEP_CODE');
 return choices;
}

export function validateMapping(mapping:Mapping,columns:string[],dataset:TransferDataset){
 const selected=Object.values(mapping).filter(Boolean);
 if(Object.keys(mapping).some(k=>!datasetFields(dataset).includes(k as keyof Mapping))||selected.some(c=>!columns.includes(c))||new Set(selected).size!==selected.length||requiredFields(dataset).some(f=>!mapping[f]))throw new HttpError(422,'Petakan field wajib ke kolom sumber yang berbeda dan tersedia.');
}
export function identity(row:{dataset:string;code?:string;regionCode?:string|null;sourceCode?:string|null;year:number|null;period:string|null;pillarId:number|null;indicator:string|null;unit:string|null;category:string|null}){
 const region=row.regionCode??row.code??row.sourceCode;
 const key=[row.dataset,region,row.year];
 if(row.dataset==='idsd-pillar')key.push(row.pillarId);
 if(row.dataset==='poverty')key.push(row.period?.trim().toLowerCase()??null);
 if(row.dataset==='rpjmd')key.push(row.indicator?.trim().toLowerCase()??null,row.category?.trim().toLowerCase()??'');
 return createHash('sha256').update(JSON.stringify(key)).digest('hex');
}
// A duplicate at upload can become unique after another row is corrected or rejected.
// Always compare the entire batch, including rows outside the current page/filter.
export function resolvedDuplicates(rows:ReadonlyArray<{id:string;normalized:unknown;status:string;decision:string;findings:unknown}>){
 const counts=new Map<string,number>();
 const candidates=new Map<string,{key:string;findings:Finding[]}>();
 for(const row of rows){
  if(row.decision==='REJECT')continue;
  const value=row.normalized as Normalized|null;
  if(!value?.dataset||!Number.isInteger(value.year))continue;
  const key=identity(value);
  counts.set(key,(counts.get(key)??0)+1);
  if(!value.regionCode||row.decision!=='PENDING'||row.status!=='ERROR')continue;
  const findings=row.findings as Finding[];
  if(!findings.some(f=>f.code==='DUPLICATE'&&f.severity==='ERROR'))continue;
  const remaining=findings.filter(f=>f.code!=='DUPLICATE');
  if(!remaining.some(f=>f.severity==='ERROR'))candidates.set(row.id,{key,findings:remaining});
 }
 for(const [id,{key}] of candidates)if(counts.get(key)!==1)candidates.delete(id);
 return candidates;
}

export function normalize(raw:TransferRow,mapping:Mapping,dataset:TransferDataset,refs:References,codeSystem:'BPS'|'KEMENDAGRI'='KEMENDAGRI',expectedLevel?:ImportRegionLevel){
 const get=(field:keyof Mapping)=>text(raw[mapping[field]||'']);
 const findings:Finding[]=[];
 const issue=(severity:Finding['severity'],code:string,message:string,field?:Finding['field'])=>findings.push({severity,code,message,...(field?{field}:{})});
 const numeric=(field:keyof Mapping,required=false)=>{
  const value=get(field);if(!value){if(required)issue('WARNING','MISSING_VALUE','Nilai di file kosong. Jika diterima, nilai akan disimpan kosong.',field);return null;}
  if(!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)){issue('ERROR','NUMBER',`${field}: gunakan angka desimal tanpa pemisah ribuan.`,field);return null;}
  const decimal=new Prisma.Decimal(value.replace(',','.'));
  if(decimal.abs().gte('100000000000000')){issue('ERROR','PRECISION',`${field}: maksimum 14 digit bulat.`,field);return null;}
  if(decimal.decimalPlaces()>10){issue('WARNING','PRECISION',`${field}: dibulatkan ke 10 digit desimal sesuai presisi database; angka asli tetap disimpan.`,field);return decimal.toDecimalPlaces(10).toFixed();}
  return decimal.toFixed();
 };
 const rawCode=get('code');
 const code=normalizedCode(rawCode,codeSystem);
 const resolved=lookupImportRegion(rawCode,codeSystem,refs);
 const region=resolved?.region;
 const dimension=resolved?.dimension;
 if(!region||!dimension){
  const problem=masterProblem(code,codeSystem,refs);
  if(problem)issue('ERROR','REGION_MASTER',problem,'code');
  else issue('ERROR','REGION',`Kode ${codeSystem} ${rawCode||'(kosong)'} belum punya padanan pada dimensi wilayah. Periksa sistem kode dan sumber resmi.`);
 }
 const sourceName=get('name');
 if(region&&dimension&&sourceName){
  if(!matchesRegionName(sourceName,region,dimension))issue('ERROR','REGION_NAME','Kode dan nama wilayah di file menunjuk ke daerah yang berbeda. Periksa keduanya sebelum menerima.','code');
 }
 if(region&&expectedLevel&&(region.level==='PROV'?'PROV':'KABKOTA')!==expectedLevel)issue('ERROR','LEVEL','Tingkat wilayah berbeda dari tabel fakta pada berkas atau sheet.');
 if(region&&dataset==='eppd'&&region.level!=='PROV'&&!refs.geoDimensions.has(region.provinceCode??''))issue('ERROR','REGION_PARENT','Provinsi induk belum tersedia pada dimensi provinsi.');
 if(region&&dataset==='rpjmd'&&region.level!=='PROV')issue('ERROR','LEVEL','Dataset RPJMD pada skema acuan hanya mendukung tingkat provinsi.');
 if(region&&dataset==='idsd-pillar'&&region.level!=='PROV')issue('ERROR','LEVEL','Skema kurasi hanya menyediakan tabel skor pilar IDSD untuk tingkat provinsi.');
 const yearText=get('year'),yearRef=refs.years.find(y=>String(y.year)===yearText||String(y.id)===yearText),parsedYear=Number(yearText),rpjmdYearAllowed=dataset==='rpjmd'&&Number.isInteger(parsedYear)&&parsedYear>=2020&&parsedYear<=2030,year=yearRef?.year??parsedYear;
 if(dataset==='rpjmd'?!rpjmdYearAllowed:!refs.curatedYears.has(year))issue('ERROR','YEAR',dataset==='rpjmd'?'Tahun kinerja RPJMD harus berada pada rentang 2020–2030.':'Tahun harus tersedia di dimensi waktu kurasi sebelum impor.');
 const value=numeric('value',true),endValue=numeric('endValue'),population=numeric('population'),povertyLine=numeric('povertyLine');
 if(dataset==='idsd-pillar'&&value===null)issue('ERROR','REQUIRED_VALUE','Skor pilar wajib terisi sesuai kamus data.');
 if(dataset==='rpjmd'&&(value===null||endValue===null))issue('ERROR','REQUIRED_VALUE','Nilai awal dan nilai akhir RPJMD wajib terisi sesuai kamus data.');
 if(dataset==='poverty'&&region?.level!=='PROV'&&(value===null||population===null||povertyLine===null))issue('ERROR','REQUIRED_VALUE','Data kemiskinan kabupaten/kota mewajibkan persentase, jumlah penduduk miskin, dan garis kemiskinan sesuai kamus data.');
 if(dataset==='poverty'&&region?.level!=='PROV'&&povertyLine!==null&&(!Number.isInteger(Number(povertyLine))||Number(povertyLine)<0||Number(povertyLine)>2147483647))issue('ERROR','INTEGER','Garis kemiskinan kabupaten/kota harus berupa bilangan bulat pada rentang 0 hingga 2.147.483.647.');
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
 for(const [field,max] of [['name',100],['indicator',50],['unit',50],['category',dataset==='rpjmd'?20:50],['period',20]] as const)if(text(normalized[field]).length>max)issue('ERROR','LENGTH',`${field}: maksimum ${max} karakter.`,field);
 const key=identity(normalized);
 const existingRows=refs.observationsByKey.get(key)??[];
 const same=(left:unknown,right:unknown)=>{
  if(left===null||left===undefined||right===null||right===undefined)return left==null&&right==null;
  try{return new Prisma.Decimal(String(left)).equals(new Prisma.Decimal(String(right)));}catch{return String(left)===String(right);}
 };
 const previousRaw=existingRows[0]?.raw as Record<string,unknown>|undefined;
 const povertyChanges=dataset!=='poverty'?[]:[
  {label:'jumlah penduduk miskin',before:previousRaw?.jumlah_penduduk_miskin,after:normalized.population},
  {label:'garis kemiskinan',before:previousRaw?.garis_kemiskinan,after:normalized.povertyLine},
 ].filter(change=>!same(change.before,change.after));
 const identical=existingRows.length===1&&(()=>{const old=existingRows[0];return old.sourceCode===normalized.code&&old.sourceName===normalized.name&&old.pillarId===normalized.pillarId&&old.indicator===normalized.indicator&&old.unit===normalized.unit&&old.period===normalized.period&&old.category===normalized.category&&same(old.value,normalized.value)&&same(old.endValue,normalized.endValue)&&!povertyChanges.length;})();
 if(existingRows.length>1)issue('ERROR','DB_DUPLICATE','Beberapa record tersimpan memiliki identitas yang sama. Rapikan record lama sebelum mengimpor perubahan ini.');
 else if(existingRows.length===1&&!identical){const old=existingRows[0],changes=povertyChanges.map(change=>`${change.label} ${change.before??'kosong'} → ${change.after??'kosong'}`);if(!same(old.value,normalized.value))changes.push(`nilai ${old.value??'kosong'} → ${normalized.value??'kosong'}`);if(!same(old.endValue,normalized.endValue))changes.push(`nilai akhir ${old.endValue??'kosong'} → ${normalized.endValue??'kosong'}`);if(old.sourceName!==normalized.name)changes.push(`nama ${old.sourceName??'kosong'} → ${normalized.name||'kosong'}`);if(old.sourceCode!==normalized.code)changes.push(`kode sumber ${old.sourceCode??'kosong'} → ${normalized.code||'kosong'}`);if(old.pillarId!==normalized.pillarId)changes.push('pilar berubah');if(old.indicator!==normalized.indicator)changes.push('indikator berubah');if(old.unit!==normalized.unit)changes.push('satuan berubah');if(old.period!==normalized.period)changes.push('periode berubah');if(old.category!==normalized.category)changes.push('kategori berubah');issue('WARNING','DB_CONFLICT',`Identitas sudah ada. Perubahan: ${changes.join('; ')}. Jika diterima, data lama akan diperbarui setelah persetujuan Administrator atau Super Admin.`);}
 return {normalized,findings,key,identical};
}
