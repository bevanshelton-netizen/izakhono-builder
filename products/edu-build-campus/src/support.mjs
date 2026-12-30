import {
  IdentityError,
  assertPermission,
  assertTenantScope,
} from './identity.mjs';

export class EduBuildSupportError extends Error {
  constructor(message, status = 409, code = 'SUPPORT_CONFLICT') {
    super(message);
    this.name = 'EduBuildSupportError';
    this.status = status;
    this.code = code;
  }
}

function requireMethods(repository, methods) {
  if (!repository || methods.some((method) => typeof repository[method] !== 'function')) {
    throw new EduBuildSupportError('Student support service is unavailable.', 503, 'SUPPORT_REPOSITORY_UNAVAILABLE');
  }
}

function requireCaseId(caseId) {
  if (typeof caseId !== 'string' || !caseId.trim() || caseId.length > 128) {
    throw new EduBuildSupportError('A valid support case reference is required.', 400, 'CASE_REFERENCE_REQUIRED');
  }
}

export async function listStudentSupportCases({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:create:self');
  requireMethods(repository, ['listStudentSupportCases']);
  return repository.listStudentSupportCases({ tenantId, userId: principal.userId });
}

export async function createStudentSupportCase({ principal, tenantId, category, subject, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:create:self');
  requireMethods(repository, ['createStudentSupportCase']);
  const categories = ['academic','administrative','technical','finance','accessibility','other'];
  if (!categories.includes(category)) {
    throw new EduBuildSupportError('Select a valid support category.', 400, 'CASE_CATEGORY_INVALID');
  }
  if (typeof subject !== 'string' || subject.trim().length < 4 || subject.trim().length > 160) {
    throw new EduBuildSupportError('Support subject must be between 4 and 160 characters.', 400, 'CASE_SUBJECT_INVALID');
  }
  return repository.createStudentSupportCase({
    tenantId, userId: principal.userId, category, subject: subject.trim(),
    caseNumber: 'EB-SUP-' + crypto.randomUUID().toUpperCase(),
  });
}

export async function listStudentSupportMessages({ principal, tenantId, caseId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:create:self');
  requireCaseId(caseId);
  requireMethods(repository, ['listStudentSupportMessages']);
  return repository.listStudentSupportMessages({ tenantId, userId: principal.userId, caseId });
}

export async function postStudentSupportMessage({ principal, tenantId, caseId, messageBody, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:create:self');
  requireCaseId(caseId);
  requireMethods(repository, ['postStudentSupportMessage']);
  if (typeof messageBody !== 'string' || !messageBody.trim() || messageBody.trim().length > 20000) {
    throw new EduBuildSupportError('Support message must contain between 1 and 20,000 characters.', 400, 'MESSAGE_INVALID');
  }
  return repository.postStudentSupportMessage({
    tenantId, userId: principal.userId, caseId, messageBody: messageBody.trim(),
    visibility: 'student_and_staff',
  });
}

export async function listAssignedSupportCases({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:manage:assigned');
  requireMethods(repository, ['listAssignedSupportCases']);
  return repository.listAssignedSupportCases({ tenantId, userId: principal.userId });
}

export async function listUnassignedSupportCases({ principal, tenantId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:assign');
  requireMethods(repository, ['listUnassignedSupportCases']);
  return repository.listUnassignedSupportCases({ tenantId });
}

export async function assignSupportCase({ principal, tenantId, caseId, assigneeUserId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:assign');
  requireCaseId(caseId);
  requireMethods(repository, ['assignSupportCase']);
  if (typeof assigneeUserId !== 'string' || !assigneeUserId.trim()) {
    throw new EduBuildSupportError('A staff assignee is required.', 400, 'ASSIGNEE_REQUIRED');
  }
  return repository.assignSupportCase({
    tenantId, actorUserId: principal.userId, caseId, assigneeUserId,
  });
}

export async function postStaffSupportMessage({
  principal, tenantId, caseId, messageBody, visibility = 'student_and_staff', repository,
}) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:manage:assigned');
  requireCaseId(caseId);
  requireMethods(repository, ['postStaffSupportMessage']);
  if (!['student_and_staff','staff_only'].includes(visibility)) {
    throw new EduBuildSupportError('Support message visibility is invalid.', 400, 'MESSAGE_VISIBILITY_INVALID');
  }
  if (typeof messageBody !== 'string' || !messageBody.trim() || messageBody.trim().length > 20000) {
    throw new EduBuildSupportError('Support message must contain between 1 and 20,000 characters.', 400, 'MESSAGE_INVALID');
  }
  return repository.postStaffSupportMessage({
    tenantId, userId: principal.userId, caseId,
    messageBody: messageBody.trim(), visibility,
  });
}

export async function listStaffSupportMessages({ principal, tenantId, caseId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:manage:assigned');
  requireCaseId(caseId);
  requireMethods(repository, ['listStaffSupportMessages']);
  return repository.listStaffSupportMessages({ tenantId, userId: principal.userId, caseId });
}

export async function resolveAssignedSupportCase({ principal, tenantId, caseId, repository }) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'support:manage:assigned');
  requireCaseId(caseId);
  requireMethods(repository, ['resolveAssignedSupportCase']);
  return repository.resolveAssignedSupportCase({
    tenantId, userId: principal.userId, caseId,
  });
}
