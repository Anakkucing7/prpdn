import { redirect } from 'next/navigation';
import RegionEntryPage from '@/components/data/region-entry-page';
import { authorize, HttpError } from '@/server/access';
import { importLimits } from '@/server/services/import-files';
import { readMapRegions } from '@/server/services/map-regions';
import '@/components/data/data-pages.css';
import '@/components/data/workflow-pages.css';

export const metadata = { title: 'Tambah Wilayah' };

export default async function Page() {
  let actor;
  try {
    actor = await authorize('regions', 'manage');
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect('/login/?next=/admin/add-region/');
    if (error instanceof HttpError && error.status === 403) return <p role="alert">Anda tidak memiliki izin untuk menambah wilayah.</p>;
    throw error;
  }
  const provinces = (await readMapRegions()).filter(r => r.level === 'PROV')
    .map(r => ({value: r.code, label: r.code + ' · ' + r.name}));
  return <RegionEntryPage provinces={provinces} limits={importLimits()} sql={actor.roleId === 'super-admin'} />;
}
