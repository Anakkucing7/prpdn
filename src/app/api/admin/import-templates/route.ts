import {z} from 'zod';
import {datasets,type TransferDataset} from '@/lib/data-transfer';
import {factTemplate,regionTemplate,templateFormats} from '@/lib/import-templates';
import {authorize,HttpError} from '@/server/access';
import {apiError} from '@/server/http';
import {datasetPermission} from '@/server/services/imports';
import {downloadImportTemplate} from '@/server/services/import-template-download';

export const runtime='nodejs';
const datasetSchema=z.enum(Object.keys(datasets) as [TransferDataset,...TransferDataset[]]);

export async function GET(request:Request){
 try{
  const query=new URL(request.url).searchParams;
  const format=z.enum(templateFormats).parse(query.get('format'));
  if(query.get('kind')==='region'){
   await authorize('regions','manage',request.headers);
   return downloadImportTemplate(regionTemplate,format);
  }
  const actor=await authorize('import','view',request.headers);
  const dataset=datasetSchema.parse(query.get('dataset'));
  datasetPermission(actor,dataset,'view');
  const level=z.enum(['PROV','KABKOTA']).parse(query.get('level'));
  const spec=factTemplate(dataset,level);
  if(!spec)throw new HttpError(422,'Template tidak tersedia untuk tingkat wilayah ini.');
  return downloadImportTemplate(spec,format);
 }catch(error){return apiError(error);}
}
