/**
 * IZAKHONO Command Centre authorization policy.
 *
 * This module consumes claims from a trusted, server-side identity verifier.
 * It intentionally does not parse bearer tokens, cookies, or request headers.
 * The caller MUST validate signature, issuer, audience, expiry and revocation
 * before constructing a principal. Never construct principals from request JSON.
 */
export type CommandCentreRole =
  | 'platform-admin'
  | 'chief-supervisor'
  | 'project-supervisor'
  | 'project-member'
  | 'auditor';

export type CommandCentreAction =
  | 'project:create' | 'project:read'
  | 'project:write' | 'asset:create' | 'asset:write' | 'asset:read'
  | 'incident:create' | 'incident:write' | 'incident:read' | 'incident:transition';

export interface VerifiedCommandCentrePrincipal {
  /** Stable subject ID from the verified identity provider. */
  subject: string;
  /** Roles issued by the trusted identity/control plane, never from client input. */
  roles: readonly CommandCentreRole[];
  /** Explicit project memberships and their granted roles. */
  projectGrants: Readonly<Record<string, readonly CommandCentreRole[]>>;
}

const GLOBAL_ROLES: readonly CommandCentreRole[] = ['platform-admin','chief-supervisor'];
const ACTION_ROLES: Record<CommandCentreAction, readonly CommandCentreRole[]> = {
  'project:create': ['platform-admin','chief-supervisor'],
  'project:read': ['platform-admin','chief-supervisor','project-supervisor','project-member','auditor'],
  'project:write': ['platform-admin','chief-supervisor'],
  'asset:create': ['platform-admin','chief-supervisor','project-supervisor'],
  'asset:write': ['platform-admin','chief-supervisor','project-supervisor'],
  'asset:read': ['platform-admin','chief-supervisor','project-supervisor','project-member','auditor'],
  'incident:create': ['platform-admin','chief-supervisor','project-supervisor'],
  'incident:write': ['platform-admin','chief-supervisor','project-supervisor'],
  'incident:read': ['platform-admin','chief-supervisor','project-supervisor','project-member','auditor'],
  'incident:transition': ['platform-admin','chief-supervisor','project-supervisor'],
};

export function isVerifiedPrincipal(value: unknown): value is VerifiedCommandCentrePrincipal {
  if (!value || typeof value !== 'object') return false;
  const principal = value as Record<string, unknown>;
  if (typeof principal.subject !== 'string' || !principal.subject.trim()) return false;
  if (!Array.isArray(principal.roles) || !principal.roles.every(role =>
    ['platform-admin','chief-supervisor','project-supervisor','project-member','auditor'].includes(String(role)))) return false;
  if (!principal.projectGrants || typeof principal.projectGrants !== 'object' || Array.isArray(principal.projectGrants)) return false;
  return Object.entries(principal.projectGrants as Record<string, unknown>).every(([projectId, roles]) =>
    !!projectId && Array.isArray(roles) && roles.every(role =>
      ['platform-admin','chief-supervisor','project-supervisor','project-member','auditor'].includes(String(role))));
}

export function createCommandCentreAccessPolicy(principal: VerifiedCommandCentrePrincipal) {
  if (!isVerifiedPrincipal(principal)) throw new Error('Invalid verified Command Centre principal');
  const globalRoles = new Set(principal.roles);
  const grants = principal.projectGrants;
  const hasGlobalAccess = GLOBAL_ROLES.some(role => globalRoles.has(role));
  return {
    actorId: principal.subject,
    accessibleProjectIds(): string[] {
      return hasGlobalAccess ? [] : Object.keys(grants).filter(id => grants[id].length > 0);
    },
    authorize(action: string, projectId?: string): boolean {
      if (!Object.prototype.hasOwnProperty.call(ACTION_ROLES, action)) return false;
      const allowed = ACTION_ROLES[action as CommandCentreAction];
      if (allowed.some(role => globalRoles.has(role))) return true;
      if (!projectId) return false;
      const projectRoles = new Set(grants[projectId] ?? []);
      return allowed.some(role => projectRoles.has(role));
    },
  };
}

/**
 * Resolve an overview's project IDs using the caller's trusted membership set.
 * Global supervisors must use an explicit server-side project enumerator so
 * that a global grant never accidentally means "unbounded database scan".
 */
export async function listAccessibleProjectIds(
  principal: VerifiedCommandCentrePrincipal,
  enumerateGlobalProjects?: () => Promise<string[]>,
): Promise<string[]> {
  const policy = createCommandCentreAccessPolicy(principal);
  if (principal.roles.some(role => GLOBAL_ROLES.includes(role))) {
    if (!enumerateGlobalProjects) return [];
    return [...new Set((await enumerateGlobalProjects()).filter(id => typeof id === 'string' && id.trim()))];
  }
  return policy.accessibleProjectIds();
}

/** Authorization callback for D1CommandCentreStore. Resolve principals from the trusted identity/membership store. */
export function createStoreAuthorizationResolver(
  resolvePrincipal: (actorId: string) => Promise<VerifiedCommandCentrePrincipal | null>,
) {
  return async (actorId: string, action: string, _entityType: string, projectId?: string): Promise<boolean> => {
    if (!actorId?.trim()) return false;
    const principal = await resolvePrincipal(actorId);
    if (!principal || !isVerifiedPrincipal(principal) || principal.subject !== actorId) return false;
    return createCommandCentreAccessPolicy(principal).authorize(action, projectId);
  };
}
