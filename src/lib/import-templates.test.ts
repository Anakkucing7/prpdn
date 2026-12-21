import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Worker} from 'node:worker_threads';
import {datasetFields,identifyImportSource,suggestedMapping} from './data-transfer';
import {factTemplates,regionTemplate} from './import-templates';

test('every fact template maps its dataset, regional level and all fields',()=>{
  for(const spec of factTemplates){
    const columns=[...spec.columns];
    for(const sheet of ['Sheet1',spec.sheet]){
      const source=identifyImportSource(spec.sheet+'.csv',sheet,columns);
      assert.deepEqual(source,{dataset:spec.dataset,level:spec.level,headerMismatch:false});
      const mapping=suggestedMapping(columns,spec.dataset,spec.level);
      assert.deepEqual(Object.keys(mapping).sort(),datasetFields(spec.dataset).sort());
      assert.equal(new Set(Object.values(mapping)).size,columns.length);
    }
  }
});

test('SQL region import reads template values only and rejects additional commands',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'prpdn-region-test-'));
  const path=join(directory,'wilayah.sql');
  const parse=async(content:string)=>{
    await writeFile(path,content);
    const worker=new Worker(join(process.cwd(),'scripts/parse-import.cjs'),{
      workerData:{path,extension:'sql',maxRows:2,sqlTemplates:[regionTemplate]},execArgv:[],
    });
    try{
      return await new Promise<{rows:{data:Record<string,string|null>}[];error?:string}>((resolve,reject)=>{
        worker.once('message',resolve);
        worker.once('error',reject);
      });
    }finally{await worker.terminate();}
  };
  const source=regionTemplate.sqlHeader+"\n-- Petunjuk\n"+regionTemplate.sqlPrefix+
    "'9901','9811','Kabupaten U''ji','Kabupaten U''ji','KAB','99',NULL,111.12,-3.42);";
  try{
    const {rows}=await parse(source);
    assert.equal(rows.length,1);
    assert.equal(rows[0].data.nama_dagri,"Kabupaten U'ji");
    assert.equal(rows[0].data.nama_region,null);
    assert.equal(rows[0].data.latitude,'-3.42');
    assert.ok((await parse(source+'\nSELECT 1;')).error);
    assert.ok((await parse(source.replace('111.12,-3.42','111.12'))).error);
    assert.ok((await parse(source.replace(regionTemplate.sqlHeader,factTemplates[0].sqlHeader))).error);
  }finally{
    await unlink(path);
    await rmdir(directory);
  }
});
