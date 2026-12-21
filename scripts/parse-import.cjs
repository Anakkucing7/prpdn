/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS worker */
// A separate, memory-limited worker keeps workbook decompression off the HTTP event loop.
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs');
const XLSX=require('xlsx');
try{
 const {path,extension,sheet,preview,maxRows,sqlPrefix,sqlHeader,sqlColumns,sqlTemplates=[]}=workerData;
 if(extension==='sql'){
  const lines=fs.readFileSync(path,'utf8').trim().split(/\r?\n/);
  const header=lines.shift();
  const legacy=!!sqlHeader&&header===sqlHeader;
  const spec=legacy?{sqlPrefix,columns:sqlColumns,sheet:'PRPDN'}:sqlTemplates.find(item=>item.sqlHeader===header);
  if(!spec)throw Error('Gunakan berkas SQL atau template SQL PRPDN dari halaman ini.');
  const rows=[];
  let total=0;
  for(const [index,source] of lines.entries()){
   const line=legacy?source:source.trim();
   if(!legacy&&(!line||line.startsWith('-- ')))continue;
   if(total>=maxRows)throw Error('Jumlah baris melebihi batas impor.');
   if(!line.startsWith(spec.sqlPrefix)||!line.endsWith(');'))throw Error(`Baris ${index+2}: gunakan satu INSERT sesuai template PRPDN per baris.`);
   let rest=line.slice(spec.sqlPrefix.length,-2);
   const values=[];
   while(rest){
    const token=legacy?/^(NULL|''|CONVERT\(0x([0-9a-f]+) USING utf8mb4\))(,|$)/:/^\s*(NULL|'(?:[^'\\]|'')*'|[+-]?\d+(?:\.\d+)?)\s*(,|$)/;
    const match=token.exec(rest);
    if(!match)throw Error(`Baris ${index+2}: gunakan angka, teks dalam petik satu, atau NULL.`);
    const literal=match[1];
    const value=literal==='NULL'?null:legacy?(literal==="''"?'':Buffer.from(match[2],'hex').toString('utf8')):literal.startsWith("'")?literal.slice(1,-1).replaceAll("''","'"):literal;
    if(!legacy&&typeof value==='string'&&value.length>10000)throw Error(`Baris ${index+2}: isi kolom terlalu panjang.`);
    values.push(value);
    rest=rest.slice(match[0].length);
    if(!rest&&match[match.length-1]===',')throw Error(`Baris ${index+2}: koma terakhir harus diikuti nilai.`);
   }
   if(values.length!==spec.columns.length)throw Error(`Baris ${index+2}: jumlah nilai tidak sama dengan kolom pada template.`);
   const data=Object.fromEntries(spec.columns.map((column,i)=>[column,values[i]]));
   if(legacy){
    for(const key of ['raw','issues','metadata']){const parsed=JSON.parse(data[key]);if(parsed===null||typeof parsed!=='object')throw Error('Metadata SQL PRPDN tidak valid.');}
   }
   total++;
   if(!preview||rows.length<20)rows.push({rowNumber:index+2,data});
  }
  if(!total)throw Error('Berkas belum memiliki baris data. Isi template sebelum mengimpor.');
  parentPort.postMessage({sheets:[spec.sheet],sheet:spec.sheet,columns:spec.columns,rows,total,sqlFormat:legacy?'ledger':'template'});
 }else{
  const names=XLSX.readFile(path,{bookSheets:true}).SheetNames;
  const selectedSheet=sheet||(names.length===1?names[0]:undefined);
  if(!selectedSheet){parentPort.postMessage({sheets:names});}
  else{
   if(!names.includes(selectedSheet))throw Error('Sheet tidak ditemukan.');
   const book=XLSX.readFile(path,{sheets:selectedSheet,dense:true,raw:true,cellFormula:false,cellHTML:false,cellStyles:false,cellText:false,sheetRows:preview?22:maxRows+2});
   const ws=book.Sheets[selectedSheet];
   const range=XLSX.utils.decode_range(ws['!fullref']||ws['!ref']||'A1');
   if(range.e.c>199)throw Error('Maksimal 200 kolom per sheet.');
   if(range.e.r>maxRows)throw Error('Jumlah baris melebihi IMPORT_MAX_ROWS.');
   const table=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,blankrows:true,raw:true});
   const columns=(table.shift()||[]).map(c=>String(c??'').trim());
   if(!columns.length||columns.some(c=>!c||c.length>191)||new Set(columns).size!==columns.length)throw Error('Baris pertama harus berisi nama kolom unik dan tidak kosong.');
   const rows=table.flatMap((cells,i)=>cells.every(c=>c===null||c==='')?[]:[{rowNumber:i+2,data:Object.fromEntries(columns.map((c,j)=>[c,cells[j]??null]))}]);
   if(rows.some(r=>Object.values(r.data).some(c=>String(c??'').length>10000)))throw Error('Isi sel melebihi 10.000 karakter.');
   if(!rows.length)throw Error('Sheet tidak memiliki baris data.');
   parentPort.postMessage({sheets:names,sheet:selectedSheet,columns,rows:preview?rows.slice(0,20):rows,total:range.e.r});
  }
 }
}catch(error){parentPort.postMessage({error:error.message});}
