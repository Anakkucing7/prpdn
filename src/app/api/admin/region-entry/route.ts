import {authorize,sameOrigin,HttpError} from '@/server/access';
import {apiError,body,json} from '@/server/http';
import {parseUpload} from '@/server/services/import-files';
import {createRegion,importRegions,previewRegionFile} from '@/server/services/region-entry';

export const runtime='nodejs';
export const maxDuration=180;

export async function POST(request:Request){
 try{
  sameOrigin(request);
  const actor=await authorize('regions','manage',request.headers);
  const query=new URL(request.url).searchParams;
  if(query.get('kind')!=='file')return json(await createRegion(await body(request),actor),201);
  const parsed=await parseUpload(request,actor.roleId==='super-admin','region');
  if(!parsed.sheet)return json({sheets:parsed.sheets});
  if(query.get('apply')==='true'){
   const expected=query.get('fingerprint');
   if(!expected||!/^[a-f0-9]{64}$/.test(expected))throw new HttpError(422,'Muat pratinjau berkas sebelum menyimpan.');
   return json(await importRegions(parsed,expected,actor),201);
  }
  return json({sheets:parsed.sheets,sheet:parsed.sheet,preview:await previewRegionFile(parsed)});
 }catch(error){return apiError(error);}
}
