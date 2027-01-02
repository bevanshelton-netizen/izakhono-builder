export type FortressRole = 'OWNER' | 'SECURITY_ADMIN' | 'ANALYST' | 'VIEWER' | 'GUARDIAN' | 'ASSURANCE_WORKER';

export interface FortressPrincipal {
  id: string;
  tenantId: string;
  role: FortressRole;
  active: boolean;
}

const permissions: Record<FortressRole, ReadonlySet<string>> = {
  OWNER: new Set(['asset:read','asset:write','scan:run','finding:read','finding:write','remediation:write','evidence:read','admin:access','creator:read','creator:write','creator:approve','creator:generate','creator:publish','recovery:read','recovery:request','recovery:approve','recovery:execute','assurance:read','assurance:manage','assurance:risk-accept']),
  SECURITY_ADMIN: new Set(['asset:read','asset:write','scan:run','finding:read','finding:write','remediation:write','evidence:read','creator:read','creator:write','creator:approve','creator:generate','creator:publish','recovery:read','recovery:request','recovery:approve','recovery:execute','assurance:read','assurance:manage']),
  ANALYST: new Set(['asset:read','scan:run','finding:read','finding:write','remediation:write','evidence:read','creator:read','creator:write','creator:approve','creator:generate','recovery:read','recovery:request','assurance:read']),
  VIEWER: new Set(['asset:read','finding:read','evidence:read','creator:read','recovery:read','assurance:read']),
  GUARDIAN: new Set(['assurance:read','assurance:signal']),
  ASSURANCE_WORKER: new Set(['assurance:read','assurance:manage'])
};

export function assertActive(principal: FortressPrincipal): void {
  if (!principal.active) throw new Error('FORTRESS access denied: principal is inactive.');
  if (!principal.id.trim() || !principal.tenantId.trim()) throw new Error('FORTRESS access denied: principal identity is incomplete.');
}

export function can(principal: FortressPrincipal, permission: string): boolean {
  assertActive(principal);
  return permissions[principal.role].has(permission);
}

export function assertPermission(principal: FortressPrincipal, permission: string): void {
  if (!can(principal, permission)) throw new Error(`FORTRESS access denied: role ${principal.role} lacks ${permission}.`);
}

export function assertTenant(principal: FortressPrincipal, tenantId: string): void {
  assertActive(principal);
  if (principal.tenantId !== tenantId) throw new Error('FORTRESS access denied: cross-tenant access is prohibited.');
}

export function authorize(principal: FortressPrincipal, tenantId: string, permission: string): void {
  assertTenant(principal, tenantId);
  assertPermission(principal, permission);
}
