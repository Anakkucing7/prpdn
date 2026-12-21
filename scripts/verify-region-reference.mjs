// Read-only check of the versioned bridge against the public BPS SIG period.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const [, ...lines]=readFileSync(new URL('../references/region-codes-bps-2025.csv',import.meta.url),'utf8').trim().split(/\r?\n/);
const local=new Map(lines.map(line=>{const columns=line.split(',');return [columns[1],columns]}));
const release=JSON.parse(readFileSync(new URL('../src/data/region-reference-release.json',import.meta.url),'utf8'));
const map=JSON.parse(readFileSync(new URL('../src/data/spatial-reference.json',import.meta.url),'utf8'));
assert.equal(lines.length,552);
assert.equal(local.size,552);

async function readOfficial(url){
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw Error('HTTP '+response.status);
   return await response.json();
  }catch(error){
   if(attempt===3)throw Error('Tidak dapat membaca '+url,{cause:error});
   await wait(1000*attempt);
  }
 }
}
async function get(path){
 const period=new URLSearchParams({periode_bps:release.bpsPeriod,periode_pum:release.dagriPeriod});
 const url='https://sig.bps.go.id/api/v1/kode-relasi/'+path+(path==='period-mapping'?'':'?'+period);
 const rows=await readOfficial(url);
 assert.ok(Array.isArray(rows)&&rows.length>0,path);
 return rows;
}

const periods=(await get('period-mapping')).filter(row=>row.bridging?.nama_bridging==='BPS - Kemendagri');
assert.ok(periods.some(row=>row.periode_bps===release.bpsPeriod&&row.periode_kl===release.dagriPeriod));
for(const row of periods){
 if(row.periode_bps>release.bpsPeriod||row.periode_kl>release.dagriPeriod){
  throw Error('Tersedia acuan baru. Tinjau BPS '+row.periode_bps+' dan Kemendagri '+row.periode_kl+' sebelum memperbarui master.');
 }
}
const big=await readOfficial(map.service+'?f=json');
assert.equal(big.serviceDescription.trim(),map.edition,'Periksa edisi terbaru batas wilayah BIG.');
const query=new URLSearchParams({where:'1=1',outFields:'KDPKAB,KDPPUM,WADMKK',returnGeometry:'false',f:'json'});
const layer=await readOfficial(map.service+'/0/query?'+query);
assert.ok(!layer.exceededTransferLimit&&Array.isArray(layer.features),'Data wilayah BIG tidak lengkap.');
const administrative=new Map(layer.features.map(({attributes:a})=>[a.KDPKAB?.replace('.',''),a]).filter(([code])=>/^\d{4}$/.test(code)));
const clean=name=>name.toUpperCase().replace(/^(KABUPATEN |KOTA )/,'').replace(/[ .]/g,'');
for(const area of map.regions.filter(area=>area.level!=='PROV')){
 const live=administrative.get(area.code);
 assert.equal(live?.KDPPUM,area.provinceCode,area.code);
 assert.equal(clean(live.WADMKK),clean(area.name),area.code);
}
assert.equal(administrative.size,514,'Periksa perubahan jumlah wilayah BIG.');
const provinces=await get('provinces');
assert.equal(provinces.length,38);
const seen=new Set(),dagriCodes=new Set();
let shortened=0;
function check(row,parent){
 const {kode_bps:bps,nama_bps:name,kode_pum:pum,nama_pum:dagriName}=row;
 assert.equal(row.periode_bps,release.bpsPeriod);
 assert.equal(row.periode_pum,release.dagriPeriod);
 assert.match(pum,parent?/^\d{2}\.\d{1,2}$/:/^\d{2}$/);
 // SIG sometimes serializes 11.10 as 11.1. Require the complete pair AND both names.
 const dotted=parent?pum.padEnd(5,'0'):pum;
 if(dotted!==pum)shortened++;
 const code=dotted.replace('.','');
 assert.ok(!seen.has(bps)&&!dagriCodes.has(code),bps);
 if(parent)assert.equal(bps.slice(0,2),parent.kode_bps);
 const type=parent?(/^KOTA\b/.test(dagriName)?'KOTA':'KAB'):'PROV';
 assert.deepEqual(local.get(bps),[parent?'KABKOTA':'PROV',bps,name,code,dotted,dagriName,parent?.kode_pum??code,type]);
 seen.add(bps);
 dagriCodes.add(code);
}
for(const province of provinces)check(province);
for(let i=0;i<provinces.length;i+=3){
 await Promise.all(provinces.slice(i,i+3).map(async province=>{
  for(const row of await get('regencies/'+province.kode_bps))check(row,province);
 }));
}
assert.equal(seen.size,local.size);
console.log({provinces:provinces.length,municipalities:seen.size-provinces.length,matched:seen.size,shortened});
