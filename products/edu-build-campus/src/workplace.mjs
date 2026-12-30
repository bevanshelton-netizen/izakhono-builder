import { assertPermission, assertTenantScope } from './identity.mjs';

export class EduBuildWorkplaceError extends Error {
  constructor(message, status = 409, code = 'WORKPLACE_CONFLICT') {
    super(message);
    this.name = 'EduBuildWorkplaceError';
    this.status = status;
    this.code = code;
  }
}

function requireMethods(repository, methods) {
  if (!repository || methods.some((method) => typeof repository[method] !== 'function')) {
    throw new EduBuildWorkplaceError('Workplace learning service is unavailable.', 503, 'WORKPLACE_REPOSITORY_UNAVAILABLE');
  }
}

function requireId(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) {
    throw new EduBuildWorkplaceError('A valid ' + label + ' reference is required.', 400, 'REFERENCE_INVALID');
  }
}

export async function listStudentWorkplacePlacements({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'workplace:read:self');
  requireMethods(repository, ['listStudentWorkplacePlacements']);
  return repository.listStudentWorkplacePlacements({ tenantId, userId: principal.userId });
}

export async function listStudentWorkplaceLogbook({ principal, tenantId, placementId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'workplace:read:self');
  requireId(placementId, 'placement');
  requireMethods(repository, ['listStudentWorkplaceLogbook']);
  return repository.listStudentWorkplaceLogbook({ tenantId, userId: principal.userId, placementId });
}

export async function submitWorkplaceLogbookEntry({
  principal, tenantId, placementId, entryDate, activitySummary, hoursClaimed,
  evidenceObjectKey = null, repository, clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'logbook:submit:self');
  requireId(placementId, 'placement');
  requireMethods(repository, ['submitWorkplaceLogbookEntry']);
  const parsedEntryDate = typeof entryDate === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(entryDate)
    ? new Date(entryDate + 'T00:00:00Z') : null;
  if (!parsedEntryDate || Number.isNaN(parsedEntryDate.getTime())
    || parsedEntryDate.toISOString().slice(0, 10) !== entryDate) {
    throw new EduBuildWorkplaceError('A valid workplace activity date is required.', 400, 'ENTRY_DATE_INVALID');
  }
  if (typeof activitySummary !== 'string' || !activitySummary.trim() || activitySummary.trim().length > 10000) {
    throw new EduBuildWorkplaceError('Activity summary must contain between 1 and 10,000 characters.', 400, 'ACTIVITY_SUMMARY_INVALID');
  }
  if (typeof hoursClaimed !== 'number' || !Number.isFinite(hoursClaimed)
    || hoursClaimed <= 0 || hoursClaimed > 24) {
    throw new EduBuildWorkplaceError('Hours claimed must be greater than zero and no more than 24 per day.', 400, 'HOURS_INVALID');
  }
  if (evidenceObjectKey !== null
    && (typeof evidenceObjectKey !== 'string' || !evidenceObjectKey.startsWith('edu-build/' + tenantId + '/'))) {
    throw new EduBuildWorkplaceError('Evidence must use the institution private object namespace.', 400, 'EVIDENCE_REFERENCE_INVALID');
  }
  return repository.submitWorkplaceLogbookEntry({
    tenantId, userId: principal.userId, placementId, entryDate,
    activitySummary: activitySummary.trim(), hoursClaimed, evidenceObjectKey,
    submittedAt: clock().toISOString(),
  });
}

export async function listMentorWorkplacePlacements({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'placement:read:assigned');
  requireMethods(repository, ['listMentorWorkplacePlacements']);
  return repository.listMentorWorkplacePlacements({ tenantId, mentorUserId: principal.userId });
}

export async function listMentorWorkplaceLogbook({ principal, tenantId, placementId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'placement:read:assigned');
  requireId(placementId, 'placement');
  requireMethods(repository, ['listMentorWorkplaceLogbook']);
  return repository.listMentorWorkplaceLogbook({ tenantId, mentorUserId: principal.userId, placementId });
}

export async function verifyWorkplaceLogbookEntry({
  principal, tenantId, entryId, mentorComment = '', repository, clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'logbook:verify:assigned');
  requireId(entryId, 'logbook entry');
  requireMethods(repository, ['verifyWorkplaceLogbookEntry']);
  if (typeof mentorComment !== 'string' || mentorComment.length > 2000) {
    throw new EduBuildWorkplaceError('Mentor comment cannot exceed 2,000 characters.', 400, 'MENTOR_COMMENT_INVALID');
  }
  return repository.verifyWorkplaceLogbookEntry({
    tenantId, mentorUserId: principal.userId, entryId,
    mentorComment: mentorComment.trim(), verifiedAt: clock().toISOString(),
  });
}
