import { Suspense } from "react";
import { readMapRegions } from "@/server/services/map-regions";
import Dashboard, { DashboardLoading } from "@/components/dashboard/dashboard";
import "./dashboard.css";
import "@/components/data/data-pages.css";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const regions = await readMapRegions({fallback:true});
  return <Suspense fallback={<DashboardLoading />}><Dashboard regions={regions} /></Suspense>;
}
