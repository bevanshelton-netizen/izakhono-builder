export type FortressRole = 'OWNER' | 'SECURITY_ADMIN' | 'ANALYST' | 'VIEWER';

export interface FortressPrincipal {
  id: string;
  tenantId: string;
  role: FortressRole;
  active: boolean;
}

const permissions: Record<FortressRole, ReadonlySet<string>> = {
  OWNER: new Set(['asset:read','asset:write','scan:run','finding:read','finding:write','remediation:write','evidence:read','admin:access','creator:read','creator:write','creator:approve','creator:generate','creator:publish','recovery:read','recovery:request','recovery:approve','recovery:execute']),
  SECURITY_ADMIN: new Set(['asset:read','asset:write','scan:run','finding:read','finding:write','remediation:write','evidence:read','creator:read','creator:write','creator:approve','creator:generate','creator:publish','recovery:read','recovery:request','recovery:approve','recovery:execute']),
  ANALYST: new Set(['asset:read','scan:run','finding:read','finding:write','remediation:write','evidence:read','creator:read','creator:write','creator:approve','creator:generate','recovery:read','recovery:request']),
  VIEWER: new Set(['asset:read','finding:read','evidence:read','creator:read','recovery:read'])
};

export function assertActive(principal: FortressPrincipal): void {
  if (!principal || typeof principal !== 'object') {
    throw new Error('FORTRESS access denied: principal is missing or invalid.');
  }
  if (principal.active !== true) {
    throw new Error('FORTRESS access denied: principal is inactive.');
  }
  if (
    typeof principal.id !== 'string' || !principal.id.trim() || principal.id !== principal.id.trim() ||
    typeof principal.tenantId !== 'string' || !principal.tenantId.trim() || principal.tenantId !== principal.tenantId.trim()
  ) {
    throw new Error('FORTRESS access denied: principal identity is incomplete.');
  }
  // Runtime data is not trusted merely because TypeScript declares a role union.
  // Reject unknown roles before indexing the permission map (including inherited keys).
  if (!Object.hasOwn(permissions, principal.role)) {
    throw new Error('FORTRESS access denied: principal role is invalid.');
  }
}

export function can(principal: FortressPrincipal, permission: string): boolean {
  assertActive(principal);
  if (typeof permission !== 'string' || !permission.trim()) return false;
  return permissions[principal.role].has(permission);
}

export function assertPermission(principal: FortressPrincipal, permission: string): void {
  if (!can(principal, permission)) {
    throw new Error(`FORTRESS access denied: role ${principal.role} lacks ${String(permission)}.`);
  }
}

export function assertTenant(principal: FortressPrincipal, tenantId: string): void {
  assertActive(principal);
  if (typeof tenantId !== 'string' || !tenantId.trim() || tenantId !== tenantId.trim()) {
    throw new Error('FORTRESS access denied: tenant scope is missing or invalid.');
  }
  if (principal.tenantId !== tenantId) {
    throw new Error('FORTRESS access denied: cross-tenant access is prohibited.');
  }
}

export function authorize(principal: FortressPrincipal, tenantId: string, permission: string): void {
  assertTenant(principal, tenantId);
  assertPermission(principal, permission);
}
