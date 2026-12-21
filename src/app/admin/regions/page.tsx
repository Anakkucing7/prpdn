import RegionsPage from "@/components/data/regions-page";
import { readMapRegions } from "@/server/services/map-regions";
import "@/components/data/data-pages.css";

export const metadata = { title: "Data Wilayah" };
export default async function Page({searchParams}:{searchParams:Promise<{code?:string}>}) {
  const {code}=await searchParams;
  const regions=await readMapRegions({includeInactive:true});
  return <RegionsPage key={code} initialCode={code} regions={regions} />;
}
