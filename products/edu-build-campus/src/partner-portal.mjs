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
