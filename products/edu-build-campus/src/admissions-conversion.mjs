import { assertAnyPermission, assertPermission, assertTenantScope } from './identity.mjs';
import { EduBuildDataError } from './postgres.mjs';

export class EduBuildAdmissionsConversionError extends Error {
  constructor(message, status = 409, code = 'ADMISSIONS_CONVERSION_CONFLICT') {
    super(message);
    this.name = 'EduBuildAdmissionsConversionError';
    this.status = status;
    this.code = code;
  }
}

export async function convertAcceptedApplication({
  principal, tenantId, applicationId, idempotencyKey,
  repository, clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  assertAnyPermission(principal, ['student:activate', 'student:manage']);
  if (!repository || typeof repository.convertAcceptedApplication !== 'function') {
    throw new EduBuildAdmissionsConversionError('Admissions conversion service is unavailable.', 503, 'ADMISSIONS_CONVERSION_UNAVAILABLE');
  }
  if (typeof applicationId !== 'string' || !applicationId.trim() || applicationId.length > 128) {
    throw new EduBuildAdmissionsConversionError('A valid application reference is required.', 400, 'APPLICATION_REFERENCE_INVALID');
  }
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8 || idempotencyKey.length > 128) {
    throw new EduBuildAdmissionsConversionError('A valid idempotency key is required.', 400, 'IDEMPOTENCY_KEY_INVALID');
  }
  return repository.convertAcceptedApplication({
    tenantId, actorUserId: principal.userId, applicationId,
    idempotencyKey: idempotencyKey.trim(), convertedAt: clock().toISOString(),
  });
}

export async function listAdmissions({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'application:read');
  if (!repository || typeof repository.listAdmissions !== 'function') {
    throw new EduBuildAdmissionsConversionError('Admissions queue service is unavailable.', 503, 'ADMISSIONS_QUEUE_UNAVAILABLE');
  }
  return repository.listAdmissions({ tenantId, actorUserId: principal.userId });
}
