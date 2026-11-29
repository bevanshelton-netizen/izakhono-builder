/**
 * CLOUD authorization contract.
 *
 * This module consumes verified identity claims supplied by an upstream
 * identity/FORTRESS integration. It does not parse tokens, authenticate users,
 * store secrets, or trust customer-supplied role fields.
 */
export type CloudRole = "owner" | "admin" | "operator" | "developer" | "reader" | "billing";
export type CloudAction =
  | "resource:read"
  | "resource:create"
  | "resource:update"
  | "resource:delete"
  | "inventory:read"
  | "project:manage"
  | "billing:read";

export interface VerifiedCloudIdentity {
  /** Stable subject ID asserted by the trusted identity provider. */
  subjectId: string;
  /** Issuer and audience must be checked by the upstream verifier. */
  issuer: string;
  audience: string;
  verifiedAt: string;
  memberships: Array<{
    tenantId: string;
    projectIds: string[];
    role: CloudRole;
  }>;
}

export interface CloudAuthorizationRequest {
  tenantId: string;
  projectId: string;
  action: CloudAction;
}

export interface AuthorizationOptions {
  now?: string;
  maxIdentityAgeMs?: number;
}

export interface AuthorizationDecision {
  allowed: boolean;
  code: "ALLOW" | "IDENTITY_UNVERIFIED" | "MEMBERSHIP_REQUIRED" | "PROJECT_SCOPE_REQUIRED" | "ROLE_FORBIDDEN" | "INVALID_REQUEST";
  subjectId?: string;
  tenantId: string;
  projectId: string;
  action: CloudAction;
}

const ROLE_ACTIONS: Record<CloudRole, ReadonlySet<CloudAction>> = {
  owner: new Set(["resource:read", "resource:create", "resource:update", "resource:delete", "inventory:read", "project:manage", "billing:read"]),
  admin: new Set(["resource:read", "resource:create", "resource:update", "resource:delete", "inventory:read", "project:manage", "billing:read"]),
  operator: new Set(["resource:read", "resource:create", "resource:update", "inventory:read"]),
  developer: new Set(["resource:read", "resource:create", "resource:update"]),
  reader: new Set(["resource:read", "inventory:read"]),
  billing: new Set(["resource:read", "billing:read"])
};

export function authorizeCloudAction(
  identity: VerifiedCloudIdentity | null | undefined,
  request: CloudAuthorizationRequest,
  options: AuthorizationOptions = {}
): AuthorizationDecision {
  const base = {
    tenantId: request.tenantId,
    projectId: request.projectId,
    action: request.action
  };
  if (
    typeof request.tenantId !== "string" || !request.tenantId.trim() ||
    typeof request.projectId !== "string" || !request.projectId.trim() ||
    typeof request.action !== "string" ||
    !Object.values(ROLE_ACTIONS).some(actions => actions.has(request.action))
  ) {
    return { ...base, allowed: false, code: "INVALID_REQUEST" };
  }
  const now = Date.parse(options.now ?? new Date().toISOString());
  const verifiedAt = identity && typeof identity.verifiedAt === "string" ? Date.parse(identity.verifiedAt) : Number.NaN;
  const maxAge = options.maxIdentityAgeMs ?? 5 * 60 * 1000;
  if (
    !identity ||
    typeof identity.subjectId !== "string" || !identity.subjectId.trim() ||
    typeof identity.issuer !== "string" || !identity.issuer.trim() ||
    typeof identity.audience !== "string" || !identity.audience.trim() ||
    !Number.isFinite(verifiedAt) ||
    !Number.isFinite(now) ||
    !Number.isSafeInteger(maxAge) || maxAge < 1 ||
    verifiedAt > now ||
    now - verifiedAt > maxAge ||
    !Array.isArray(identity.memberships)
  ) {
    return { ...base, allowed: false, code: "IDENTITY_UNVERIFIED" };
  }

  const tenantMemberships = identity.memberships.filter(m =>
    m &&
    typeof m.tenantId === "string" && m.tenantId.trim().length > 0 &&
    Array.isArray(m.projectIds) &&
    m.projectIds.every(projectId => typeof projectId === "string" && projectId.trim().length > 0) &&
    typeof m.role === "string" &&
    Object.prototype.hasOwnProperty.call(ROLE_ACTIONS, m.role) &&
    m.tenantId === request.tenantId
  );
  if (tenantMemberships.length === 0) {
    return { ...base, allowed: false, code: "MEMBERSHIP_REQUIRED", subjectId: identity.subjectId };
  }

  const projectMemberships = tenantMemberships.filter(m => m.projectIds.includes(request.projectId));
  if (projectMemberships.length === 0) {
    return { ...base, allowed: false, code: "PROJECT_SCOPE_REQUIRED", subjectId: identity.subjectId };
  }

  const allowed = projectMemberships.some(m => ROLE_ACTIONS[m.role]?.has(request.action));
  return {
    ...base,
    allowed,
    code: allowed ? "ALLOW" : "ROLE_FORBIDDEN",
    subjectId: identity.subjectId
  };
}
