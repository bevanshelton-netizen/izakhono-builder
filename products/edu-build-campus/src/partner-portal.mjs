import { assertPermission, assertTenantScope } from './identity.mjs';
import { EduBuildDataError } from './postgres.mjs';

export class EduBuildPartnerPortalError extends Error {
  constructor(message, status = 409, code = 'PARTNER_PORTAL_CONFLICT') {
    super(message);
    this.name = 'EduBuildPartnerPortalError';
    this.status = status;
    this.code = code;
  }
}

function requireRepository(repository, method) {
  if (!repository || typeof repository[method] !== 'function') {
    throw new EduBuildPartnerPortalError('Workplace partner portal service is unavailable.', 503, 'PARTNER_PORTAL_UNAVAILABLE');
  }
}

function scope(principal, tenantId, permission) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, permission);
}

export async function getPartnerDashboard({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:read:self');
  requireRepository(repository, 'getPartnerDashboard');
  return repository.getPartnerDashboard({ tenantId, userId: principal.userId });
}

export async function listPartnerPlacements({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:read:placements');
  requireRepository(repository, 'listPartnerPlacements');
  return repository.listPartnerPlacements({ tenantId, userId: principal.userId });
}

export async function listPartnerSites({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:manage:sites');
  requireRepository(repository, 'listPartnerSites');
  return repository.listPartnerSites({ tenantId, userId: principal.userId });
}

export async function listPartnerMembers({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:manage:members');
  requireRepository(repository, 'listPartnerMembers');
  return repository.listPartnerMembers({ tenantId, userId: principal.userId });
}

export async function proposePartnerSite({
  principal, tenantId, siteCode, siteName, addressLine = null,
  locality = null, province = null, postalCode = null,
  repository, clock = () => new Date(),
}) {
  scope(principal, tenantId, 'partner:manage:sites');
  requireRepository(repository, 'proposePartnerSite');
  if (typeof siteCode !== 'string' || !/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(siteCode)) {
    throw new EduBuildPartnerPortalError('Site code must be 3–32 uppercase letters, digits or hyphens.', 400, 'SITE_CODE_INVALID');
  }
  if (typeof siteName !== 'string' || !siteName.trim() || siteName.trim().length > 160) {
    throw new EduBuildPartnerPortalError('A site name of up to 160 characters is required.', 400, 'SITE_NAME_INVALID');
  }
  for (const [field, value, max] of [
    ['address', addressLine, 240], ['locality', locality, 120],
    ['province', province, 80], ['postal code', postalCode, 16],
  ]) {
    if (value !== null && (typeof value !== 'string' || value.length > max)) {
      throw new EduBuildPartnerPortalError('The partner site ' + field + ' is invalid.', 400, 'SITE_FIELD_INVALID');
    }
  }
  return repository.proposePartnerSite({
    tenantId, userId: principal.userId, siteCode, siteName: siteName.trim(),
    addressLine, locality, province, postalCode, createdAt: clock().toISOString(),
  });
}

function randomInvitationToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/g,'');
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2,'0')).join('');
}

export async function invitePartnerUser({
  principal, tenantId, email, partnerRole, repository, deliverInvitation,
  publicOrigin, clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  if (principal.role !== 'workplace_partner_admin') {
    throw new EduBuildPartnerPortalError('Only a partner administrator may invite organisation users.',403,'PARTNER_ADMIN_REQUIRED');
  }
  assertPermission(principal, 'partner:manage:members');
  requireRepository(repository, 'createPartnerInvitation');
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new EduBuildPartnerPortalError('Enter a valid invitation email address.',400,'PARTNER_INVITATION_EMAIL_INVALID');
  }
  if (!['placement_coordinator','workplace_mentor'].includes(partnerRole)) {
    throw new EduBuildPartnerPortalError('Partner administrators may invite placement coordinators or workplace mentors only.',400,'PARTNER_INVITATION_ROLE_INVALID');
  }
  if (typeof deliverInvitation !== 'function') {
    throw new EduBuildPartnerPortalError('IZAKHONO partner invitation delivery is not connected.',503,'PARTNER_INVITATION_DELIVERY_UNAVAILABLE');
  }
  let origin;
  try { origin = new URL(publicOrigin); } catch {
    throw new EduBuildPartnerPortalError('The institutional public origin is not configured.',503,'PARTNER_INVITATION_ORIGIN_UNAVAILABLE');
  }
  if (origin.protocol !== 'https:' || origin.username || origin.password) {
    throw new EduBuildPartnerPortalError('Partner invitation links require the verified HTTPS institutional origin.',503,'PARTNER_INVITATION_ORIGIN_INVALID');
  }
  const token = randomInvitationToken();
  const tokenHash = await sha256Hex(token);
  const createdAt = clock();
  const expiresAt = new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  const invitation = await repository.createPartnerInvitation({
    tenantId, userId: principal.userId, email: normalizedEmail, partnerRole,
    tokenHash, expiresAt: expiresAt.toISOString(), createdAt: createdAt.toISOString(),
  });
  const link = new URL('/partner-invite.html', origin);
  link.hash = new URLSearchParams({ tenant: tenantId, token }).toString();
  try {
    await deliverInvitation({
      to: normalizedEmail,
      subject: 'EDU-BUILD workplace partner invitation',
      partnerName: invitation.partnerName,
      partnerRole,
      invitationUrl: link.toString(),
      expiresAt: expiresAt.toISOString(),
    });
  } catch {
    try {
      await repository.revokePartnerInvitation({
        tenantId, userId: principal.userId, invitationId: invitation.id,
        revokedAt: clock().toISOString(),
      });
    } catch { /* failed delivery is still fail-closed; pending token expires */ }
    throw new EduBuildPartnerPortalError('The partner invitation could not be delivered. No usable invitation was issued.',503,'PARTNER_INVITATION_DELIVERY_FAILED');
  }
  return {
    id: invitation.id, invitedEmail: normalizedEmail, partnerName: invitation.partnerName,
    expiresAt: expiresAt.toISOString(), deliveryStatus: 'sent',
  };
}

export async function revokePartnerInvitation({ principal, tenantId, invitationId, repository, clock = () => new Date() }) {
  assertTenantScope(principal, tenantId);
  if (principal.role !== 'workplace_partner_admin') {
    throw new EduBuildPartnerPortalError('Only a partner administrator may revoke organisation invitations.',403,'PARTNER_ADMIN_REQUIRED');
  }
  assertPermission(principal, 'partner:manage:members');
  requireRepository(repository, 'revokePartnerInvitation');
  return repository.revokePartnerInvitation({
    tenantId, userId: principal.userId, invitationId, revokedAt: clock().toISOString(),
  });
}

export async function claimPartnerInvitation({
  request, tenantId, token, sessionVerifier, registryDirectory,
  systemActorUserId, repository, clock = () => new Date(),
}) {
  requireRepository(repository, 'claimPartnerInvitation');
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    throw new EduBuildPartnerPortalError('The partner invitation token is invalid.',400,'PARTNER_INVITATION_TOKEN_INVALID');
  }
  if (!sessionVerifier || typeof sessionVerifier.verifySession !== 'function'
    || !registryDirectory || typeof registryDirectory.findVerifiedProfile !== 'function'
    || typeof systemActorUserId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(systemActorUserId)) {
    throw new EduBuildPartnerPortalError('IZAKHONO Registry/FORTRESS partner identity provisioning is not connected.',503,'PARTNER_IDENTITY_PROVISIONING_UNAVAILABLE');
  }
  const session = await sessionVerifier.verifySession(request);
  if (!session?.active || typeof session.subjectId !== 'string' || !session.subjectId.trim()) throw new EduBuildPartnerPortalError('Sign in with your verified IZAKHONO identity to claim this invitation.',401,'REGISTRY_SESSION_REQUIRED');
  if (session.tenantId !== tenantId) throw new EduBuildPartnerPortalError('The invitation does not belong to the authenticated institution.',403,'PARTNER_INVITATION_TENANT_MISMATCH');
  const profile = await registryDirectory.findVerifiedProfile({
    subjectId: session.subjectId, tenantId: session.tenantId,
  });
  if (!profile || profile.emailVerified !== true || typeof profile.email !== 'string'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())
    || typeof profile.displayName !== 'string' || !profile.displayName.trim()) {
    throw new EduBuildPartnerPortalError('A verified Registry email and profile are required to claim this invitation.',403,'REGISTRY_PROFILE_NOT_VERIFIED');
  }
  const tokenHash = await sha256Hex(token);
  return repository.claimPartnerInvitation({
    tenantId, systemActorUserId, tokenHash,
    identitySubject: session.subjectId,
    email: profile.email.trim().toLowerCase(),
    displayName: profile.displayName.trim().slice(0,160),
    claimedAt: clock().toISOString(),
  });
}

export async function listPendingPartnerMemberships({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:activate:members');
  requireRepository(repository, 'listPendingPartnerMemberships');
  return repository.listPendingPartnerMemberships({ tenantId, actorUserId: principal.userId });
}

export async function activatePartnerMembership({ principal, tenantId, membershipId, repository, clock = () => new Date() }) {
  scope(principal, tenantId, 'partner:activate:members');
  requireRepository(repository, 'activatePartnerMembership');
  return repository.activatePartnerMembership({
    tenantId, actorUserId: principal.userId, membershipId,
    activatedAt: clock().toISOString(),
  });
}

export async function revokePartnerMembership({
  principal, tenantId, membershipId, repository, clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  requireRepository(repository, 'revokePartnerMembership');
  const partnerScoped = principal.role === 'workplace_partner_admin';
  if (partnerScoped) {
    assertPermission(principal, 'partner:manage:members');
  } else {
    assertPermission(principal, 'partner:activate:members');
  }
  return repository.revokePartnerMembership({
    tenantId, actorUserId: principal.userId, membershipId,
    revokedAt: clock().toISOString(), partnerScoped,
  });
}

export async function listInstitutionalPartners({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:manage:organisations');
  requireRepository(repository, 'listInstitutionalPartners');
  return repository.listInstitutionalPartners({ tenantId, actorUserId: principal.userId });
}

export async function registerInstitutionalPartner({
  principal, tenantId, partnerCode, legalName, industry = null, repository,
  clock = () => new Date(),
}) {
  scope(principal, tenantId, 'partner:register:organisations');
  requireRepository(repository, 'registerInstitutionalPartner');
  if (typeof partnerCode !== 'string' || !/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(partnerCode)) {
    throw new EduBuildPartnerPortalError('Partner code must be 3–32 uppercase letters, digits or hyphens.', 400, 'PARTNER_CODE_INVALID');
  }
  if (typeof legalName !== 'string' || !legalName.trim() || legalName.trim().length > 200) {
    throw new EduBuildPartnerPortalError('A legal organisation name of up to 200 characters is required.', 400, 'PARTNER_LEGAL_NAME_INVALID');
  }
  if (industry !== null && (typeof industry !== 'string' || industry.trim().length > 120)) {
    throw new EduBuildPartnerPortalError('Industry must be 120 characters or fewer.', 400, 'PARTNER_INDUSTRY_INVALID');
  }
  return repository.registerInstitutionalPartner({
    tenantId, actorUserId: principal.userId, partnerCode,
    legalName: legalName.trim(), industry: industry?.trim() || null,
    createdAt: clock().toISOString(),
  });
}

const PARTNER_TRANSITIONS = Object.freeze({
  due_diligence: new Set(['prospective']),
  approved: new Set(['due_diligence']),
  suspended: new Set(['approved']),
  inactive: new Set(['prospective','due_diligence','suspended']),
});

export async function transitionInstitutionalPartner({
  principal, tenantId, partnerId, nextStatus, reason = null,
  agreementReference = null, agreementEvidenceKey = null,
  repository, verifyAgreementEvidence, clock = () => new Date(),
}) {
  scope(principal, tenantId, 'partner:manage:organisations');
  requireRepository(repository, 'transitionInstitutionalPartner');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(partnerId || ''))) {
    throw new EduBuildPartnerPortalError('A valid partner organisation identifier is required.', 400, 'PARTNER_ID_INVALID');
  }
  if (!Object.hasOwn(PARTNER_TRANSITIONS, nextStatus)) {
    throw new EduBuildPartnerPortalError('The requested partner status is not supported.', 400, 'PARTNER_STATUS_INVALID');
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) {
    throw new EduBuildPartnerPortalError('A review reason of up to 1,000 characters is required.', 400, 'PARTNER_REVIEW_REASON_REQUIRED');
  }
  if (nextStatus === 'approved') {
    if (typeof agreementReference !== 'string' || !agreementReference.trim() || agreementReference.trim().length > 120) {
      throw new EduBuildPartnerPortalError('A signed agreement reference is required for approval.', 400, 'PARTNER_AGREEMENT_REFERENCE_REQUIRED');
    }
    const expectedPrefix = 'edu-build/' + tenantId + '/';
    if (typeof agreementEvidenceKey !== 'string' || !agreementEvidenceKey.startsWith(expectedPrefix)
      || agreementEvidenceKey.length > 512 || agreementEvidenceKey.includes('..')
      || agreementEvidenceKey.includes('\\')) {
      throw new EduBuildPartnerPortalError('A tenant-scoped private agreement evidence key is required.', 400, 'PARTNER_AGREEMENT_EVIDENCE_INVALID');
    }
    if (typeof verifyAgreementEvidence !== 'function') {
      throw new EduBuildPartnerPortalError('Private evidence verification is not connected; partner approval remains blocked.', 503, 'PARTNER_EVIDENCE_VERIFIER_UNAVAILABLE');
    }
    const verified = await verifyAgreementEvidence({
      tenantId, objectKey: agreementEvidenceKey, purpose: 'workplace-partner-agreement',
    });
    if (verified?.verified !== true || verified?.malwareScanStatus !== 'clean' || verified?.private !== true) {
      throw new EduBuildPartnerPortalError('The signed agreement evidence has not passed private-storage and malware verification.', 409, 'PARTNER_AGREEMENT_EVIDENCE_UNVERIFIED');
    }
  } else if (agreementReference !== null || agreementEvidenceKey !== null) {
    throw new EduBuildPartnerPortalError('Agreement evidence fields are accepted only when approving a partner.', 400, 'PARTNER_EVIDENCE_UNEXPECTED');
  }
  return repository.transitionInstitutionalPartner({
    tenantId, actorUserId: principal.userId, partnerId, nextStatus,
    reason: reason.trim(), agreementReference: agreementReference?.trim() ?? null,
    agreementEvidenceKey, transitionedAt: clock().toISOString(),
    allowedPreviousStatuses: [...PARTNER_TRANSITIONS[nextStatus]],
  });
}

export async function listInstitutionalPartnerSites({ principal, tenantId, repository }) {
  scope(principal, tenantId, 'partner:review:sites');
  requireRepository(repository, 'listInstitutionalPartnerSites');
  return repository.listInstitutionalPartnerSites({ tenantId, actorUserId: principal.userId });
}

const SITE_TRANSITIONS = Object.freeze({
  under_review: new Set(['proposed']),
  approved: new Set(['under_review']),
  suspended: new Set(['approved']),
  closed: new Set(['suspended']),
});

export async function transitionInstitutionalPartnerSite({
  principal, tenantId, siteId, nextStatus, reason, repository, clock = () => new Date(),
}) {
  scope(principal, tenantId, 'partner:review:sites');
  requireRepository(repository, 'transitionInstitutionalPartnerSite');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(siteId || ''))) {
    throw new EduBuildPartnerPortalError('A valid workplace site identifier is required.', 400, 'PARTNER_SITE_ID_INVALID');
  }
  if (!Object.hasOwn(SITE_TRANSITIONS, nextStatus)) {
    throw new EduBuildPartnerPortalError('The requested workplace site status is not supported.', 400, 'PARTNER_SITE_STATUS_INVALID');
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) {
    throw new EduBuildPartnerPortalError('A site review reason of up to 1,000 characters is required.', 400, 'PARTNER_SITE_REVIEW_REASON_REQUIRED');
  }
  return repository.transitionInstitutionalPartnerSite({
    tenantId, actorUserId: principal.userId, siteId, nextStatus,
    reason: reason.trim(), reviewedAt: clock().toISOString(),
    allowedPreviousStatuses: [...SITE_TRANSITIONS[nextStatus]],
  });
}
