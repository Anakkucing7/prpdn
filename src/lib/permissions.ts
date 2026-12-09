export const permissionModules = ['dashboard','comparison','regions','idsd','kfd','poverty','eppd','rpjmd','indicators','years','import','validation','users','roles','activity','settings'] as const;
export type PermissionModule = typeof permissionModules[number];
export type Permission = 'view' | 'manage' | 'approve';
export type Permissions = Partial<Record<PermissionModule, Permission[]>>;
export const roleNames = { 'public-viewer':'Public Viewer', 'internal-viewer':'Internal Viewer', operator:'Operator', validator:'Validator', administrator:'Administrator', 'super-admin':'Super Admin' } as const;
export type RoleId = keyof typeof roleNames;
export function effectivePermissions(roleId: string | undefined, permissions: Permissions): Permissions {
  if (roleId === 'super-admin') return Object.fromEntries(permissionModules.map(module => [module, ['view', 'manage', 'approve']])) as Permissions;
  // Older stored roles predate the comparison module; preserve explicit denials.
  return roleId === 'administrator' && !Object.hasOwn(permissions, 'comparison')
    ? { ...permissions, comparison: ['view'] }
    : permissions;
}
export function initialPermissions(role:RoleId):Permissions {
  if(role==='super-admin') return Object.fromEntries(permissionModules.map(module => [module, ['view', 'manage', 'approve']])) as Permissions;
  if(role==='public-viewer') return {};
  const result:Permissions={};
  for(const key of permissionModules) {
    if(['dashboard','comparison','regions','idsd','kfd','poverty','eppd','rpjmd'].includes(key)) result[key]=['view'];
    if(['operator','validator','administrator','super-admin'].includes(role)&&['idsd','kfd','poverty','eppd','rpjmd','import'].includes(key)) result[key]=['view','manage'];
    if(['validator','administrator','super-admin'].includes(role)&&key==='validation') result[key]=['view','manage','approve'];
    if(['administrator','super-admin'].includes(role)&&['regions','indicators','years','users','settings'].includes(key)) result[key]=['view','manage'];
    if(['operator','validator','administrator','super-admin'].includes(role)&&key==='activity') result[key]=['view'];
  }
  return result;
}
export function permitted(permissions:Permissions, module:PermissionModule, action:Permission='view') { return permissions[module]?.includes(action)??false; }
export function canApproveImport(roleId:string,permissions:Permissions) { return ['administrator','super-admin'].includes(roleId) && (roleId==='super-admin'||permitted(permissions,'validation','approve')); }
