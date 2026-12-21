import { LayoutDashboard, ChartNoAxesCombined, Map, MapPinPlus, FileChartColumn, Landmark, Users, ClipboardList, Target, ListTree, CalendarDays, Upload, Download, ClipboardCheck, ShieldCheck, History, Settings, Newspaper, type LucideIcon } from "lucide-react";
import { effectivePermissions, permitted, type PermissionModule, type Permissions } from './permissions';

export type NavigationItem = { slug: string; label: string; icon: LucideIcon; phase: number };
export const navigation: { label: string; items: NavigationItem[] }[] = [
  { label: "Ringkasan", items: [
    { slug: "dashboard", label: "Dashboard", icon: LayoutDashboard, phase: 2 },
    { slug: "comparison", label: "Perbandingan Data", icon: ChartNoAxesCombined, phase: 2 },
  ] },
  { label: "Kelola Data", items: [
    { slug: "regions", label: "Data Wilayah", icon: Map, phase: 3 },
    { slug: "idsd", label: "Data IDSD", icon: FileChartColumn, phase: 3 },
    { slug: "kfd", label: "Data KFD", icon: Landmark, phase: 6 },
    { slug: "poverty", label: "Data Kemiskinan", icon: Users, phase: 6 },
    { slug: "eppd", label: "Data EPPD", icon: ClipboardList, phase: 6 },
    { slug: "rpjmd", label: "Data RPJMD", icon: Target, phase: 6 },
  ] },
  { label: "Master Data", items: [
    { slug: "indicators", label: "Master Indikator", icon: ListTree, phase: 4 },
    { slug: "years", label: "Master Tahun", icon: CalendarDays, phase: 4 },
  ] },
  { label: "Pengelolaan Data", items: [
    { slug: "add-region", label: "Tambah Wilayah", icon: MapPinPlus, phase: 5 },
    { slug: "import", label: "Import Data", icon: Upload, phase: 5 },
    { slug: "export", label: "Ekspor Data", icon: Download, phase: 5 },
    { slug: "validation", label: "Validasi Data", icon: ClipboardCheck, phase: 5 },
  ] },
  { label: "Sistem", items: [
    { slug: "news", label: "News CMS", icon: Newspaper, phase: 6 },
    { slug: "users", label: "Manajemen Pengguna", icon: Users, phase: 6 },
    { slug: "roles", label: "Role & Hak Akses", icon: ShieldCheck, phase: 6 },
    { slug: "activity", label: "Log Aktivitas", icon: History, phase: 6 },
    { slug: "settings", label: "Pengaturan", icon: Settings, phase: 6 },
  ] },
];

export function navigationForPermissions(roleId?: string, permissions: Permissions = {}) {
  permissions = effectivePermissions(roleId, permissions);
  return navigation.map(group => ({ ...group, items: group.items.filter(item => {
    if (roleId === 'super-admin') return true;
    if (item.slug === 'add-region') return permitted(permissions,'regions','manage');
    if (item.slug === 'news') return roleId === 'administrator';
    if (item.slug === 'roles') return false;
    if (item.slug === 'activity' && roleId !== 'administrator') return false;
    if (item.slug === 'export') return roleId !== 'public-viewer' && (['idsd', 'kfd', 'poverty', 'eppd', 'rpjmd'] as const).some(dataset => permitted(permissions, dataset));
    return permitted(permissions, item.slug as PermissionModule);
  }) })).filter(group => group.items.length > 0);
}
