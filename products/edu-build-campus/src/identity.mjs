const ROLES = new Set([
  'applicant',
  'student',
  'lecturer',
  'assessor',
  'academic_advisor',
  'admissions_officer',
  'finance_officer',
  'programme_manager',
  'registrar',
  'quality_assurance',
  'workplace_mentor',
  'workplace_partner_admin',
  'workplace_partner_coordinator',
  'administrator',
]);

const ROLE_PERMISSIONS = Object.freeze({
  applicant: ['application:read:self', 'application:withdraw:self', 'document:read:self', 'document:upload:self'],
  student: ['profile:read:self', 'enrolment:read:self', 'learning:access', 'assessment:submit', 'assessment:read:self', 'document:read:self', 'document:upload:self', 'support:create:self', 'finance:read:self', 'finance:pay:self', 'workplace:read:self', 'logbook:submit:self'],
  lecturer: ['class:read:assigned', 'learning:manage:assigned', 'course:manage:assigned', 'lesson:manage:assigned', 'assignment:manage:assigned', 'progress:read:assigned', 'assessment:read:assigned', 'assessment:grade:assigned'],
  assessor: ['assessment:read:assigned', 'assessment:grade:assigned', 'assessment:moderate:assigned'],
  academic_advisor: ['student:read:assigned', 'progress:read:assigned', 'support:manage:assigned', 'support:assign'],
  admissions_officer: ['application:read', 'application:decide', 'student:activate', 'document:verify', 'document:verify:assigned'],
  finance_officer: ['finance:read', 'finance:manage', 'student:read:finance'],
  programme_manager: ['programme:manage', 'course:manage', 'cohort:manage', 'class:manage:assigned', 'progress:read:programme', 'partner:activate:members', 'partner:manage:organisations', 'partner:register:organisations', 'partner:review:sites'],
  registrar: ['application:read', 'student:read', 'student:manage', 'enrolment:manage', 'assessment:read:assigned', 'assessment:release'],
  quality_assurance: ['quality:read', 'quality:manage', 'publication:verify', 'course:publish', 'assignment:publish', 'assessment:moderate', 'assessment:release', 'partner:activate:members', 'partner:manage:organisations', 'partner:review:sites'],
  workplace_mentor: ['placement:read:assigned', 'logbook:verify:assigned', 'partner:read:self', 'partner:read:placements'],
  workplace_partner_admin: ['partner:read:self', 'partner:manage:members', 'partner:manage:sites', 'partner:read:placements'],
  workplace_partner_coordinator: ['partner:read:self', 'partner:read:placements', 'partner:manage:placements', 'partner:manage:sites'],
  administrator: [
    'institution:manage', 'users:manage', 'audit:read', 'programme:manage',
    'application:read', 'application:decide', 'student:activate', 'student:read',
    'student:manage', 'enrolment:manage', 'document:verify', 'document:verify:assigned', 'quality:read', 'partner:activate:members', 'partner:manage:organisations', 'partner:register:organisations', 'partner:review:sites',
    'quality:manage', 'publication:verify', 'class:read:assigned',
    'class:manage:assigned', 'learning:manage:assigned', 'course:manage', 'course:manage:assigned', 'lesson:manage:assigned', 'assignment:manage:assigned', 'cohort:manage', 'course:publish', 'assignment:publish', 'progress:read:programme',
    'progress:read:assigned', 'support:manage:assigned', 'support:assign', 'finance:read',
    'finance:manage', 'student:read:finance', 'assessment:read:assigned',
    'assessment:grade:assigned', 'assessment:moderate:assigned', 'assessment:moderate', 'assessment:release',
    'placement:read:assigned', 'logbook:verify:assigned', 'placement:manage',
  ],
});

export class IdentityError extends Error {
  constructor(message, status = 403, code = 'ACCESS_DENIED') {
    super(message);
    this.name = 'IdentityError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Resolve a principal from a server-verified Registry/FORTRESS session and
 * the EDU-BUILD institution's own user directory. Session claims never grant
 * institutional roles: the role is loaded from EDU-BUILD's authoritative row.
 *
 * verifier.verifySession(request) must validate signature/introspection,
 * issuer, audience, expiry and revocation. directory.findByIdentity(...) must
 * query the institution-scoped user record using a trusted tenant context.
 */
export async function resolveInstitutionPrincipal({
  request,
  expectedTenantId,
  verifier,
  directory,
  now = new Date(),
}) {
  if (!expectedTenantId || typeof expectedTenantId !== 'string') {
    throw new IdentityError('Institution tenant is not configured.', 503, 'TENANT_NOT_CONFIGURED');
  }
  if (!verifier || typeof verifier.verifySession !== 'function') {
    throw new IdentityError('Registry/FORTRESS session verifier is unavailable.', 503, 'IDENTITY_ADAPTER_UNAVAILABLE');
  }
  if (!directory || typeof directory.findByIdentity !== 'function') {
    throw new IdentityError('EDU-BUILD user directory is unavailable.', 503, 'USER_DIRECTORY_UNAVAILABLE');
  }

  const session = await verifier.verifySession(request);
  if (!session || session.active !== true) {
    throw new IdentityError('A valid active institutional session is required.', 401, 'SESSION_REQUIRED');
  }
  const expiry = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now.getTime()) {
    throw new IdentityError('Institutional session has expired.', 401, 'SESSION_EXPIRED');
  }
  if (
    typeof session.subjectId !== 'string' || !session.subjectId.trim()
    || typeof session.sessionId !== 'string' || !session.sessionId.trim()
    || typeof session.tenantId !== 'string' || session.tenantId !== expectedTenantId
  ) {
    throw new IdentityError('Session is not authorised for this institution.', 403, 'INSTITUTION_SCOPE_DENIED');
  }

  const user = await directory.findByIdentity({
    tenantId: expectedTenantId,
    identitySubject: session.subjectId,
  });
  if (
    !user
    || user.tenantId !== expectedTenantId
    || user.identitySubject !== session.subjectId
    || user.accountStatus !== 'active'
    || !ROLES.has(user.role)
    || typeof user.id !== 'string'
    || !user.id.trim()
  ) {
    throw new IdentityError('No active EDU-BUILD institutional account is linked to this identity.', 403, 'INSTITUTION_ACCOUNT_DENIED');
  }

  return Object.freeze({
    userId: user.id,
    identitySubject: user.identitySubject,
    tenantId: expectedTenantId,
    role: user.role,
    sessionId: session.sessionId,
    expiresAt: new Date(expiry).toISOString(),
  });
}

export function hasPermission(principal, permission) {
  if (!principal || !ROLES.has(principal.role) || !principal.userId || !principal.tenantId) return false;
  return ROLE_PERMISSIONS[principal.role].includes(permission);
}

export function assertPermission(principal, permission) {
  if (!hasPermission(principal, permission)) {
    throw new IdentityError('Institutional role is not authorised for this action.', 403, 'ROLE_PERMISSION_DENIED');
  }
}

export function assertAnyPermission(principal, permissions) {
  if (!Array.isArray(permissions) || !permissions.some((permission) => hasPermission(principal, permission))) {
    throw new IdentityError('Institutional role is not authorised for this action.', 403, 'ROLE_PERMISSION_DENIED');
  }
}

export function assertTenantScope(principal, expectedTenantId) {
  if (!principal || !expectedTenantId || principal.tenantId !== expectedTenantId) {
    throw new IdentityError('Cross-institution access is prohibited.', 403, 'INSTITUTION_SCOPE_DENIED');
  }
}

export function assertSelfOrPermission(principal, recordOwnerUserId, staffPermission) {
  if (!principal || !recordOwnerUserId) {
    throw new IdentityError('Record ownership could not be established.', 403, 'RECORD_SCOPE_DENIED');
  }
  if (principal.role === 'student' || principal.role === 'applicant') {
    if (principal.userId !== recordOwnerUserId) {
      throw new IdentityError('You may access only your own institutional record.', 403, 'SELF_ACCESS_ONLY');
    }
    return;
  }
  assertPermission(principal, staffPermission);
}

export function assertAssignedToPrincipal(principal, assignedUserIds, permission) {
  assertPermission(principal, permission);
  if (!Array.isArray(assignedUserIds) || !assignedUserIds.includes(principal.userId)) {
    throw new IdentityError('This record is not assigned to your institutional account.', 403, 'ASSIGNMENT_SCOPE_DENIED');
  }
}

export function rolePermissions(role) {
  return ROLES.has(role) ? [...ROLE_PERMISSIONS[role]] : [];
}
