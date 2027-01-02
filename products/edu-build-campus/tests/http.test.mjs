import test from 'node:test';
import assert from 'node:assert/strict';
import { createEduBuildApi } from '../src/http.mjs';
import { EduBuildDataError } from '../src/postgres.mjs';

const TENANT = 'edu-build-institution';
const API = 'https://campus.invalid/api/edu-build/v1';
const activeSession = {
  active: true,
  subjectId: 'registry-subject',
  tenantId: TENANT,
  sessionId: 'session-1',
  expiresAt: '2027-01-01T00:00:00.000Z',
};
const staffUser = {
  id: 'staff-1',
  tenantId: TENANT,
  identitySubject: 'registry-subject',
  role: 'admissions_officer',
  accountStatus: 'active',
};

function makeApi(overrides = {}) {
  const calls = [];
  const dependencies = {
    tenantId: TENANT,
    database: {
      async listPublicCatalogue(tenantId) {
        calls.push(['catalogue', tenantId]);
        return [{ programme_code: 'SC-001', publication_verified: true }];
      },
      async getPublicProgramme(tenantId, code) {
        calls.push(['programme', tenantId, code]);
        return code === 'SC-001' ? { programme_code: code } : null;
      },
    },
    verifier: { async verifySession() { return activeSession; } },
    directory: { async findByIdentity({ tenantId, identitySubject }) {
      calls.push(['identity', tenantId, identitySubject]);
      return staffUser;
    } },
    services: {},
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
    ...overrides,
  };
  return { handle: createEduBuildApi(dependencies), calls, dependencies };
}

test('public catalogue uses server-configured institution tenant, ignoring query tenant selectors', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/catalogue?tenant_id=attacker-tenant'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.programmes.length, 1);
  assert.deepEqual(f.calls[0], ['catalogue', TENANT]);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('public programme lookup is parameterised by the server tenant and URL code', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/catalogue/SC-001'));
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls[0], ['programme', TENANT, 'SC-001']);
});

test('authenticated me endpoint resolves role from institutional directory', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/me', { headers: { 'x-edu-build-role': 'administrator' } }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.role, 'admissions_officer');
  assert.equal(body.user.id, 'staff-1');
});

test('admissions workspace denies student and only exposes staff service to authorised roles', async () => {
  const f = makeApi({
    directory: { async findByIdentity() { return { ...staffUser, role: 'student' }; } },
    services: { async listAdmissions() { throw new Error('must not be called'); } },
  });
  const response = await f.handle(new Request(API + '/staff/admissions'));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'ROLE_PERMISSION_DENIED');
});

test('student assessment attachment upload is same-origin and receives raw file bytes', async () => {
  let input = null;
  const studentUser = { ...staffUser, id: 'student-1', role: 'student' };
  const f = makeApi({
    directory: { async findByIdentity() { return studentUser; } },
    services: { async uploadAssessmentSubmissionAttachment(value) { input = value; return { id: 'attachment-1' }; } },
  });
  const response = await f.handle(new Request(API + '/me/assessment-submissions/submission-1/attachments', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/pdf' },
    body: new Uint8Array([0x25,0x50,0x44,0x46,0x2d]),
  }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).attachment.id, 'attachment-1');
  assert.equal(input.principal.userId, 'student-1');
  assert.equal(input.submissionId, 'submission-1');
  assert.equal(input.mediaType, 'application/pdf');
  assert.equal(input.bytes.byteLength, 5);
});

test('lesson media upload is same-origin and requires an authenticated lecturer route', async () => {
  let input = null;
  const lecturerUser = { ...staffUser, id: 'lecturer-1', role: 'lecturer' };
  const f = makeApi({
    directory: { async findByIdentity() { return lecturerUser; } },
    services: { async uploadLessonMediaAsset(value) { input = value; return { id: 'media-1' }; } },
  });
  const response = await f.handle(new Request(API + '/staff/lessons/lesson-1/media', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/pdf' },
    body: new Uint8Array([0x25,0x50,0x44,0x46,0x2d]),
  }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).asset.id, 'media-1');
  assert.equal(input.principal.userId, 'lecturer-1');
  assert.equal(input.lessonId, 'lesson-1');
});

test('private assessment attachment read redirects without caching the signed URL', async () => {
  const studentUser = { ...staffUser, id: 'student-1', role: 'student' };
  const f = makeApi({
    directory: { async findByIdentity() { return studentUser; } },
    services: { async createAssessmentSubmissionAttachmentRead() { return { url: 'https://private.invalid/assessment-signed', expiresAt: '2026-12-30T00:01:00.000Z' }; } },
  });
  const response = await f.handle(new Request(API + '/me/assessment-attachments/attachment-1'));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://private.invalid/assessment-signed');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('private lesson media read returns only a short-lived signed document', async () => {
  let input = null;
  const studentUser = { ...staffUser, id: 'student-1', role: 'student' };
  const f = makeApi({
    directory: { async findByIdentity() { return studentUser; } },
    services: { async createLessonMediaRead(value) { input = value; return { url: 'https://private.invalid/signed', expiresAt: '2026-12-30T00:01:00.000Z' }; } },
  });
  const response = await f.handle(new Request(API + '/lesson-media/media-1'));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://private.invalid/signed');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(input.assetId, 'media-1');
  assert.equal(input.tenantId, TENANT);
});

test('partner administrator invitation route forwards only approved role fields', async () => {
  let input = null;
  const partnerAdmin = { ...staffUser, id: 'partner-admin-1', role: 'workplace_partner_admin' };
  const f = makeApi({
    directory: { async findByIdentity() { return partnerAdmin; } },
    services: { async invitePartnerUser(value) { input = value; return { id: 'invite-1', invitedEmail: 'mentor@example.com' }; } },
  });
  const response = await f.handle(new Request(API + '/partner/invitations', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'mentor@example.com', partner_role: 'workplace_mentor' }),
  }));
  assert.equal(response.status, 201);
  assert.equal(input.principal.userId, 'partner-admin-1');
  assert.equal(input.partnerRole, 'workplace_mentor');
});

test('partner invitation claim is delegated to Registry verification without trusting browser identity', async () => {
  let input = null;
  const f = makeApi({
    services: { async claimPartnerInvitation(value) { input = value; return { membershipStatus: 'invited' }; } },
  });
  const response = await f.handle(new Request(API + '/partner/invitations/claim', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ tenant_id: TENANT, token: 'a'.repeat(43) }),
  }));
  assert.equal(response.status, 200);
  assert.equal(input.tenantId, TENANT);
  assert.equal(input.token, 'a'.repeat(43));
  assert.ok(input.request instanceof Request);
});

test('institutional partner membership activation requires the authorised staff permission', async () => {
  let input = null;
  const institutionAdmin = { ...staffUser, id: 'institution-admin', role: 'administrator' };
  const f = makeApi({
    directory: { async findByIdentity() { return institutionAdmin; } },
    services: { async activatePartnerMembership(value) { input = value; return { membershipStatus: 'active' }; } },
  });
  const response = await f.handle(new Request(API + '/staff/partner-memberships/membership-1/activate', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(response.status, 200);
  assert.equal(input.membershipId, 'membership-1');
  assert.equal(input.principal.userId, 'institution-admin');
});

test('partner administrator can revoke a member in the authenticated organisation', async () => {
  let input = null;
  const partnerAdmin = { ...staffUser, id: 'partner-admin-1', role: 'workplace_partner_admin' };
  const f = makeApi({
    directory: { async findByIdentity() { return partnerAdmin; } },
    services: { async revokePartnerMembership(value) { input = value; return { membershipStatus: 'revoked' }; } },
  });
  const response = await f.handle(new Request(API + '/partner/members/member-1/revoke', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(response.status, 200);
  assert.equal(input.membershipId, 'member-1');
  assert.equal(input.principal.userId, 'partner-admin-1');
});

test('institutional staff can revoke partner membership across the tenant', async () => {
  let input = null;
  const institutionAdmin = { ...staffUser, id: 'institution-admin', role: 'administrator' };
  const f = makeApi({
    directory: { async findByIdentity() { return institutionAdmin; } },
    services: { async revokePartnerMembership(value) { input = value; return { membershipStatus: 'revoked', accountSuspended: true }; } },
  });
  const response = await f.handle(new Request(API + '/staff/partner-memberships/member-1/revoke', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(response.status, 200);
  assert.equal(input.membershipId, 'member-1');
  assert.equal(input.principal.userId, 'institution-admin');
});

test('admissions queue receives the verified institutional principal', async () => {
  let input = null;
  const f = makeApi({
    services: { async listAdmissions(value) { input = value; return [{ id: 'app-1' }]; } },
  });
  const response = await f.handle(new Request(API + '/staff/admissions'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).applications.length, 1);
  assert.equal(input.principal.userId, 'staff-1');
  assert.equal(input.tenantId, TENANT);
});

test('accepted application conversion requires same-origin and forwards idempotency key', async () => {
  let input = null;
  const f = makeApi({
    services: { async convertAcceptedApplication(value) { input = value; return { studentNumber: 'EBI-2027-000001', alreadyConverted: false }; } },
  });
  const response = await f.handle(new Request(API + '/staff/applications/app-1/convert', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'idempotency-key': 'convert-app-0001' },
  }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).conversion.studentNumber, 'EBI-2027-000001');
  assert.equal(input.applicationId, 'app-1');
  assert.equal(input.idempotencyKey, 'convert-app-0001');
  assert.equal(input.principal.userId, 'staff-1');
});

test('application conversion rejects cross-origin requests before calling the service', async () => {
  let called = false;
  const f = makeApi({
    services: { async convertAcceptedApplication() { called = true; return {}; } },
  });
  const response = await f.handle(new Request(API + '/staff/applications/app-1/convert', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'idempotency-key': 'convert-app-0002' },
  }));
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test('admissions intake stays closed until privacy and transactional services are configured', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://campus.invalid' },
    body: JSON.stringify({ applicant_name: 'Test', applicant_email: 'test@example.invalid' }),
  }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not open yet/);
});

test('JSON endpoints reject lookalike media types while accepting JSON with charset parameters', async () => {
  let limited = 0;
  let created = 0;
  const f = makeApi({
    admissionsEnabled: true,
    privacyNoticeVersion: 'approved-v1',
    services: {
      async rateLimit() { limited += 1; return { allowed: true }; },
      async createApplication() { created += 1; return { reference: 'APP-TEST-JSON' }; },
    },
  });
  const body = JSON.stringify({
    applicant_name: 'Applicant One',
    applicant_email: 'applicant@example.invalid',
    programme_code: 'SC-001',
    intake_code: '2027-01',
    consent: true,
    privacy_notice_version: 'approved-v1',
  });
  for (const contentType of ['application/jsonp', 'application/jsonx', 'text/application/json']) {
    const response = await f.handle(new Request(API + '/applications', {
      method: 'POST',
      headers: { 'content-type': contentType, origin: 'https://campus.invalid', 'idempotency-key': 'request-json-01' },
      body,
    }));
    assert.equal(response.status, 415, contentType);
  }
  assert.equal(limited, 0);
  assert.equal(created, 0);

  const accepted = await f.handle(new Request(API + '/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8', origin: 'https://campus.invalid', 'idempotency-key': 'request-json-02' },
    body,
  }));
  assert.equal(accepted.status, 201);
  assert.equal(limited, 1);
  assert.equal(created, 1);
});

test('enabled admissions requires same-origin, current privacy acknowledgement and idempotency', async () => {
  let created = 0;
  let limited = 0;
  const f = makeApi({
    admissionsEnabled: true,
    privacyNoticeVersion: 'approved-v1',
    services: {
      async rateLimit() { limited += 1; return { allowed: true }; },
      async createApplication(input) { created += 1; return { reference: 'APP-TEST-1', tenantId: input.tenantId }; },
    },
  });
  const base = {
    applicant_name: 'Applicant One',
    applicant_email: 'applicant@example.invalid',
    programme_code: 'SC-001',
    intake_code: '2027-01',
    consent: true,
    privacy_notice_version: 'approved-v1',
  };
  const crossOrigin = await f.handle(new Request(API + '/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.invalid', 'idempotency-key': 'request-0001' },
    body: JSON.stringify(base),
  }));
  assert.equal(crossOrigin.status, 403);

  const missingConsent = await f.handle(new Request(API + '/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://campus.invalid', 'idempotency-key': 'request-0002' },
    body: JSON.stringify({ ...base, consent: false }),
  }));
  assert.equal(missingConsent.status, 400);

  const accepted = await f.handle(new Request(API + '/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://campus.invalid', 'idempotency-key': 'request-0003' },
    body: JSON.stringify(base),
  }));
  assert.equal(accepted.status, 201);
  assert.equal(created, 1);
  assert.equal(limited, 1);
});

test('staff decisions require role, same-origin, idempotency and a reason', async () => {
  let decisionInput = null;
  const f = makeApi({
    services: {
      async decideApplication(input) { decisionInput = input; return { id: input.applicationId, status: input.decision }; },
    },
  });
  const response = await f.handle(new Request(API + '/staff/applications/app-1/decision', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://campus.invalid',
      'idempotency-key': 'decision-0001',
    },
    body: JSON.stringify({ decision: 'accepted', reason: 'All admission requirements checked.' }),
  }));
  assert.equal(response.status, 200);
  assert.equal(decisionInput.tenantId, TENANT);
  assert.equal(decisionInput.principal.userId, 'staff-1');
  assert.equal(decisionInput.applicationId, 'app-1');
});

test('unknown API routes return a stable not-found response', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/not-a-route'));
  assert.equal(response.status, 404);
});


test('private document upload route derives identity and tenant from the verified session', async () => {
  let received = null;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'applicant-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'applicant', accountStatus: 'active' };
    } },
    services: {
      async uploadApplicationDocument(input) {
        received = input;
        return { id: 'doc-1', verificationStatus: 'pending' };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/applications/app-1/documents', {
    method: 'POST',
    headers: {
      origin: 'https://campus.invalid',
      'content-type': 'application/pdf',
      'x-document-type': 'identity_document',
    },
    body: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
  }));
  assert.equal(response.status, 201);
  assert.equal(received.tenantId, TENANT);
  assert.equal(received.principal.userId, 'applicant-1');
  assert.equal(received.applicationId, 'app-1');
  assert.equal(received.mediaType, 'application/pdf');
  assert.equal(received.bytes.byteLength, 5);
});

test('private document upload route rejects cross-origin requests before reading data', async () => {
  let called = false;
  const f = makeApi({
    services: { async uploadApplicationDocument() { called = true; } },
  });
  const response = await f.handle(new Request(API + '/me/applications/app-1/documents', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'content-type': 'application/pdf', 'x-document-type': 'identity_document' },
    body: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
  }));
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test('private document read route returns only a short-lived access result', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: {
      async createApplicationDocumentRead(input) {
        assert.equal(input.principal.userId, 'student-1');
        assert.equal(input.tenantId, TENANT);
        return { url: 'https://private.invalid/signed', expiresAt: '2026-12-30T00:01:00.000Z' };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/documents/doc-1'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.document.url, 'https://private.invalid/signed');
  assert.equal(Object.hasOwn(body.document, 'objectKey'), false);
});


test('student dashboard reads are scoped to the authenticated institutional user', async () => {
  let dashboardInput = null;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async getStudentDashboard(input) {
        dashboardInput = input;
        return { student: { studentNumber: 'EB-2027-0001' }, courses: [], upcomingAssignments: [] };
      },
      async listOwnEnrolments(input) {
        assert.deepEqual(input, { tenantId: TENANT, userId: 'student-1' });
        return [{ programme_code: 'SC-001' }];
      },
    },
  });
  const dashboardResponse = await f.handle(new Request(API + '/me/dashboard?user_id=attacker'));
  assert.equal(dashboardResponse.status, 200);
  assert.deepEqual(dashboardInput, { tenantId: TENANT, userId: 'student-1' });
  const enrolmentResponse = await f.handle(new Request(API + '/me/enrolments'));
  assert.equal(enrolmentResponse.status, 200);
  assert.equal((await enrolmentResponse.json()).enrolments.length, 1);
});

test('applicant and staff roles cannot use the student-only dashboard', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'applicant-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'applicant', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async getStudentDashboard() { throw new Error('must not be called'); },
    },
  });
  const response = await f.handle(new Request(API + '/me/dashboard'));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'ROLE_PERMISSION_DENIED');
});


test('student course content is authorized and private lesson keys are never returned', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async getStudentCourseContent(input) {
        assert.deepEqual(input, { tenantId: TENANT, userId: 'student-1', courseCode: 'SC-001' });
        return {
          courseCode: 'SC-001',
          modules: [{ lessons: [{ id: 'lesson-1', lessonType: 'video', hasLegacyContent: true }] }],
        };
      },
    },
    services: {
      async createLessonContentRead(input) {
        assert.equal(input.lessonId, 'lesson-1');
        return { url: 'https://private.invalid/lesson', expiresAt: '2026-12-30T00:01:00.000Z' };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/courses/SC-001'));
  assert.equal(response.status, 200);
  const lesson = (await response.json()).course.modules[0].lessons[0];
  assert.equal(lesson.resource.url, 'https://private.invalid/lesson');
  assert.equal(Object.hasOwn(lesson, 'contentObjectKey'), false);
});

test('student course content never exposes a private key when signed media service is absent', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async getStudentCourseContent() {
        return { modules: [{ lessons: [{ id: 'lesson-1', hasLegacyContent: true }] }] };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/courses/SC-001'));
  assert.equal(response.status, 200);
  const lesson = (await response.json()).course.modules[0].lessons[0];
  assert.equal(lesson.resourceStatus, 'not_connected');
  assert.equal(Object.hasOwn(lesson, 'contentObjectKey'), false);
});

test('student lesson progress write uses authenticated user and institution context', async () => {
  let progressInput = null;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async updateStudentLessonProgress(input) {
        progressInput = input;
        return { state: 'in_progress', percent: 50, lastPositionSeconds: 30 };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/lessons/lesson-1/progress?user_id=attacker', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ progress_percent: 50, last_position_seconds: 30, user_id: 'attacker' }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(progressInput, {
    tenantId: TENANT, userId: 'student-1', lessonId: 'lesson-1',
    progressPercent: 50, lastPositionSeconds: 30,
  });
});

test('student assignments and released results are role-gated and user-scoped', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async listStudentAssignments(input) { assert.equal(input.userId, 'student-1'); return [{ id: 'assignment-1' }]; },
      async listStudentResults(input) { assert.equal(input.userId, 'student-1'); return [{ id: 'result-1' }]; },
    },
  });
  const assignments = await f.handle(new Request(API + '/me/assignments'));
  assert.equal((await assignments.json()).assignments.length, 1);
  const results = await f.handle(new Request(API + '/me/results'));
  assert.equal((await results.json()).results.length, 1);
});


test('lesson progress endpoint rejects malformed progress values', async () => {
  let called = false;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async updateStudentLessonProgress() { called = true; return {}; },
    },
  });
  const response = await f.handle(new Request(API + '/me/lessons/lesson-1/progress', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ progress_percent: 'fifty', last_position_seconds: -1 }),
  }));
  assert.equal(response.status, 400);
  assert.equal(called, false);
});


test('student assessment submission endpoint is same-origin and idempotency protected', async () => {
  let submissionInput = null;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async submitStudentAssignment(input) {
        submissionInput = input;
        return { id: 'submission-1', status: 'submitted', replayed: false };
      },
    },
  });
  const response = await f.handle(new Request(API + '/me/assignments/assignment-1/submissions', {
    method: 'POST',
    headers: {
      origin: 'https://campus.invalid',
      'content-type': 'application/json',
      'idempotency-key': 'submission-key-001',
    },
    body: JSON.stringify({ submission_text: 'My assessment response', user_id: 'attacker' }),
  }));
  assert.equal(response.status, 201);
  assert.deepEqual(submissionInput, {
    tenantId: TENANT,
    userId: 'student-1',
    assignmentId: 'assignment-1',
    submissionText: 'My assessment response',
    idempotencyKey: 'submission-key-001',
  });
});

test('assessment submission replay returns HTTP 200 and closed assignments return a conflict', async () => {
  const replay = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async submitStudentAssignment() { return { id: 'submission-1', replayed: true }; },
    },
  });
  const replayResponse = await replay.handle(new Request(API + '/me/assignments/assignment-1/submissions', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json', 'idempotency-key': 'submission-key-001' },
    body: JSON.stringify({ submission_text: 'My assessment response' }),
  }));
  assert.equal(replayResponse.status, 200);

  const closed = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async submitStudentAssignment() { throw new EduBuildDataError('The assignment submission window has closed.', 409, 'ASSIGNMENT_CLOSED'); },
    },
  });
  const closedResponse = await closed.handle(new Request(API + '/me/assignments/assignment-1/submissions', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json', 'idempotency-key': 'submission-key-002' },
    body: JSON.stringify({ submission_text: 'Late response' }),
  }));
  assert.equal(closedResponse.status, 409);
  assert.equal((await closedResponse.json()).code, 'ASSIGNMENT_CLOSED');
});

test('assessment submission rejects cross-origin and non-student callers', async () => {
  let called = false;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'applicant-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'applicant', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async submitStudentAssignment() { called = true; return {}; },
    },
  });
  const response = await f.handle(new Request(API + '/me/assignments/assignment-1/submissions', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json', 'idempotency-key': 'submission-key-003' },
    body: JSON.stringify({ submission_text: 'My response' }),
  }));
  assert.equal(response.status, 403);
  assert.equal(called, false);
});


test('lecturers can create modules only within assigned courses; only programme managers create courses', async () => {
  let moduleInput = null;
  const lecturer = makeApi({
    directory: { async findByIdentity() {
      return { id: 'lecturer-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'lecturer', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async createCourseModule(input) { moduleInput = input; return { id: 'module-1' }; },
      async createCourse() { throw new Error('lecturer must not create institutional courses'); },
    },
  });
  const moduleResponse = await lecturer.handle(new Request(API + '/staff/courses/course-1/modules', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ module_code: 'M-01', title: 'Introduction', sort_order: 1 }),
  }));
  assert.equal(moduleResponse.status, 201);
  assert.equal(moduleInput.actorUserId, 'lecturer-1');

  const courseResponse = await lecturer.handle(new Request(API + '/staff/courses', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ programme_code: 'SC-001', course_code: 'SC-001-A', title: 'Foundations' }),
  }));
  assert.equal(courseResponse.status, 403);

  const manager = makeApi({
    directory: { async findByIdentity() {
      return { id: 'manager-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'programme_manager', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async createCourse(input) { assert.equal(input.actorUserId, 'manager-1'); return { id: 'course-1' }; },
    },
  });
  const managerResponse = await manager.handle(new Request(API + '/staff/courses', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ programme_code: 'SC-001', course_code: 'SC-001-A', title: 'Foundations' }),
  }));
  assert.equal(managerResponse.status, 201);
});

test('quality assurance controls publication while lecturers and assessors retain separate duties', async () => {
  let publishCalls = 0;
  const lecturer = makeApi({
    directory: { async findByIdentity() {
      return { id: 'lecturer-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'lecturer', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async publishCourse() { publishCalls += 1; return { id: 'course-1' }; },
    },
  });
  const denied = await lecturer.handle(new Request(API + '/staff/courses/course-1/publish', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(denied.status, 403);
  assert.equal(publishCalls, 0);

  const qa = makeApi({
    directory: { async findByIdentity() {
      return { id: 'qa-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'quality_assurance', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async publishCourse() { publishCalls += 1; return { id: 'course-1', course_status: 'published' }; },
      async releaseAssessmentResult() { return { id: 'submission-1', submission_status: 'released' }; },
    },
  });
  const published = await qa.handle(new Request(API + '/staff/courses/course-1/publish', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(published.status, 200);
  assert.equal(publishCalls, 1);
  const released = await qa.handle(new Request(API + '/staff/assessments/submission-1/release', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(released.status, 200);
});

test('assessors can moderate assigned work but cannot release official results', async () => {
  let moderationCalls = 0;
  let releaseCalls = 0;
  const assessor = makeApi({
    directory: { async findByIdentity() {
      return { id: 'assessor-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'assessor', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async moderateAssessmentSubmission(input) { moderationCalls += 1; assert.equal(input.decision, 'approved'); return { id: 'submission-1', submission_status: 'moderated' }; },
      async releaseAssessmentResult() { releaseCalls += 1; return {}; },
    },
  });
  const moderated = await assessor.handle(new Request(API + '/staff/assessments/submission-1/moderate', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ decision: 'approved', comments: 'Moderation passed.' }),
  }));
  assert.equal(moderated.status, 200);
  const released = await assessor.handle(new Request(API + '/staff/assessments/submission-1/release', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(released.status, 403);
  assert.equal(moderationCalls, 1);
  assert.equal(releaseCalls, 0);
});


test('lecturers can open assigned cohorts and registrars can activate valid memberships', async () => {
  let opened = false;
  let activated = false;
  const lecturer = makeApi({
    directory: { async findByIdentity() {
      return { id: 'lecturer-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'lecturer', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async activateClassGroup(input) { opened = input.classGroupId === 'group-1'; return { id: 'group-1', group_status: 'open' }; },
    },
  });
  const openResponse = await lecturer.handle(new Request(API + '/staff/cohorts/group-1/open', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(openResponse.status, 200);
  assert.equal(opened, true);

  const registrar = makeApi({
    directory: { async findByIdentity() {
      return { id: 'registrar-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'registrar', accountStatus: 'active' };
    } },
    database: {
      async listPublicCatalogue() { return []; },
      async getPublicProgramme() { return null; },
      async activateClassMembership(input) {
        activated = input.membershipId === 'membership-1';
        return { id: 'membership-1', membership_status: 'active' };
      },
    },
  });
  const activateResponse = await registrar.handle(new Request(API + '/staff/cohorts/group-1/memberships/membership-1/activate', {
    method: 'POST', headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(activateResponse.status, 200);
  assert.equal(activated, true);
});


test('student finance summary is available only to an authenticated student', async () => {
  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: { async getStudentFinanceSummary(input) {
      assert.equal(input.principal.userId, 'student-1');
      return { invoices: [{ invoice_number: 'EB-001', outstanding_cents: 250000 }], payments: [] };
    } },
  });
  const response = await student.handle(new Request(API + '/me/finance'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).finance.invoices[0].outstanding_cents, 250000);

  const staff = makeApi({
    services: { async getStudentFinanceSummary() { throw new Error('must not be called'); } },
  });
  const denied = await staff.handle(new Request(API + '/me/finance'));
  assert.equal(denied.status, 403);
});

test('student payment intent route accepts only an invoice reference and idempotency key', async () => {
  let created = 0;
  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: { async createStudentPaymentIntent(input) {
      created += 1;
      assert.equal(input.principal.userId, 'student-1');
      assert.equal(input.invoiceId, 'invoice-1');
      assert.equal(input.idempotencyKey, 'student-payment-0001');
      return { status: 'pending', paymentUrl: 'https://securepay.ikhokha.red/pay-1' };
    } },
  });
  const response = await student.handle(new Request(API + '/me/finance/payment-intents', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json', 'idempotency-key': 'student-payment-0001' },
    body: JSON.stringify({ invoice_id: 'invoice-1' }),
  }));
  assert.equal(response.status, 201);
  assert.equal(created, 1);

  const clientAmount = await student.handle(new Request(API + '/me/finance/payment-intents', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json', 'idempotency-key': 'student-payment-0002' },
    body: JSON.stringify({ invoice_id: 'invoice-1', amount_cents: 1 }),
  }));
  assert.equal(clientAmount.status, 400);
  assert.equal(created, 1);
});

test('iKhokha webhook route is server-to-server and uses only the configured institution tenant', async () => {
  let received;
  const f = makeApi({
    services: { async processIkhokhaPaymentWebhook(input) {
      received = input;
      return { accepted: true, settled: true, duplicate: false };
    } },
  });
  const response = await f.handle(new Request(API + '/webhooks/ikhokha', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'ik-appid': 'merchant-app', 'ik-sign': 'signed' },
    body: JSON.stringify({
      paylinkID: 'paylink-1',
      status: 'SUCCESS',
      responseCode: '00',
      externalTransactionID: 'EDU-transaction-001',
    }),
  }));
  assert.equal(response.status, 200);
  assert.equal(received.tenantId, TENANT);
  assert.equal(received.body.paylinkID, 'paylink-1');
  assert.equal(received.headers.get('ik-sign'), 'signed');
});


test('student support routes expose only student-owned support operations', async () => {
  let created = 0;
  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: {
      async createStudentSupportCase(input) {
        created += 1;
        assert.equal(input.principal.userId, 'student-1');
        return { id: 'case-1', category: input.category, subject: input.subject };
      },
      async listStudentSupportMessages(input) {
        assert.equal(input.caseId, 'case-1');
        return [{ id: 'message-1', visibility: 'student_and_staff' }];
      },
    },
  });
  const create = await student.handle(new Request(API + '/me/support-cases', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ category: 'academic', subject: 'Need help with course access' }),
  }));
  assert.equal(create.status, 201);
  assert.equal(created, 1);

  const messages = await student.handle(new Request(API + '/me/support-cases/case-1/messages'));
  assert.equal(messages.status, 200);
  assert.equal((await messages.json()).messages[0].visibility, 'student_and_staff');
});

test('staff support routes require assigned-support permissions and restrict case assignment', async () => {
  const calls = [];
  const advisor = makeApi({
    directory: { async findByIdentity() {
      return { id: 'advisor-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'academic_advisor', accountStatus: 'active' };
    } },
    services: {
      async listUnassignedSupportCases() { return [{ id: 'case-1' }]; },
      async assignSupportCase(input) { calls.push(['assign', input]); return { id: input.caseId, assigned_to: input.assigneeUserId }; },
      async postStaffSupportMessage(input) { calls.push(['message', input]); return input; },
      async resolveAssignedSupportCase(input) { calls.push(['resolve', input]); return { id: input.caseId, case_status: 'resolved' }; },
    },
  });
  const queue = await advisor.handle(new Request(API + '/staff/support-cases/unassigned'));
  assert.equal(queue.status, 200);
  const assign = await advisor.handle(new Request(API + '/staff/support-cases/case-1/assign', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ assignee_user_id: 'advisor-1' }),
  }));
  assert.equal(assign.status, 200);
  const note = await advisor.handle(new Request(API + '/staff/support-cases/case-1/messages', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ message_body: 'Internal review note', visibility: 'staff_only' }),
  }));
  assert.equal(note.status, 201);
  assert.equal(calls[1][1].visibility, 'staff_only');
  const resolve = await advisor.handle(new Request(API + '/staff/support-cases/case-1/resolve', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid' },
  }));
  assert.equal(resolve.status, 200);
  assert.equal((await resolve.json()).supportCase.case_status, 'resolved');

  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
  });
  const denied = await student.handle(new Request(API + '/staff/support-cases/unassigned'));
  assert.equal(denied.status, 403);
});


test('student workplace routes accept only logbook activity data and never client evidence keys', async () => {
  let submitted = 0;
  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: {
      async listStudentWorkplacePlacements() { return [{ id: 'placement-1' }]; },
      async submitWorkplaceLogbookEntry(input) {
        submitted += 1;
        assert.equal(input.placementId, 'placement-1');
        assert.equal(input.hoursClaimed, 4);
        return { id: 'entry-1', entry_status: 'submitted' };
      },
    },
  });
  const placements = await student.handle(new Request(API + '/me/workplace-placements'));
  assert.equal(placements.status, 200);
  const submit = await student.handle(new Request(API + '/me/workplace-placements/placement-1/logbook', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ entry_date: '2026-12-30', activity_summary: 'Supervised practical session', hours_claimed: 4 }),
  }));
  assert.equal(submit.status, 201);
  assert.equal(submitted, 1);
  const unsafe = await student.handle(new Request(API + '/me/workplace-placements/placement-1/logbook', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ entry_date: '2026-12-30', activity_summary: 'Evidence upload', hours_claimed: 4, evidence_object_key: 'public/file.pdf' }),
  }));
  assert.equal(unsafe.status, 400);
  assert.equal(submitted, 1);
});

test('mentor workplace route verifies only through the mentor role service', async () => {
  let verified = 0;
  const mentor = makeApi({
    directory: { async findByIdentity() {
      return { id: 'mentor-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'workplace_mentor', accountStatus: 'active' };
    } },
    services: { async verifyWorkplaceLogbookEntry(input) {
      verified += 1;
      assert.equal(input.entryId, 'entry-1');
      return { id: 'entry-1', entry_status: 'verified' };
    } },
  });
  const response = await mentor.handle(new Request(API + '/mentor/logbook/entry-1/verify', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ mentor_comment: 'Verified.' }),
  }));
  assert.equal(response.status, 200);
  assert.equal(verified, 1);

  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
  });
  const denied = await student.handle(new Request(API + '/mentor/placements'));
  assert.equal(denied.status, 403);
});

test('workplace evidence upload accepts raw file bytes only through same-origin authenticated route', async () => {
  let received;
  const student = makeApi({
    directory: { async findByIdentity() {
      return { id: 'student-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'student', accountStatus: 'active' };
    } },
    services: { async uploadWorkplaceEvidence(input) {
      received = input;
      return { entryId: input.entryId, hasEvidence: true };
    } },
  });
  const pdf = new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31]);
  const response = await student.handle(new Request(API + '/me/workplace-logbook/entry-1/evidence', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/pdf' },
    body: pdf,
  }));
  assert.equal(response.status, 201);
  assert.equal(received.principal.userId, 'student-1');
  assert.equal(received.entryId, 'entry-1');
  assert.equal(received.mediaType, 'application/pdf');
  assert.equal(received.bytes.byteLength, pdf.byteLength);
  const crossOrigin = await student.handle(new Request(API + '/me/workplace-logbook/entry-1/evidence', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'content-type': 'application/pdf' },
    body: pdf,
  }));
  assert.equal(crossOrigin.status, 403);
});

test('workplace evidence read route delegates to owner and assigned-mentor policy', async () => {
  let reads = 0;
  const mentor = makeApi({
    directory: { async findByIdentity() {
      return { id: 'mentor-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'workplace_mentor', accountStatus: 'active' };
    } },
    services: { async createWorkplaceEvidenceRead(input) {
      reads += 1;
      assert.equal(input.principal.userId, 'mentor-1');
      assert.equal(input.entryId, 'entry-1');
      return { url: 'https://private.invalid/signed', expiresAt: '2026-12-30T00:01:00.000Z' };
    } },
  });
  const response = await mentor.handle(new Request(API + '/mentor/logbook/entry-1/evidence'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).document.url, 'https://private.invalid/signed');
  assert.equal(reads, 1);
});


test('staff rubric API lists criteria only for an assigned academic identity', async () => {
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'lecturer-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'lecturer', accountStatus: 'active' };
    } },
    database: {
      async listAssessmentRubric(input) {
        assert.equal(input.tenantId, TENANT);
        assert.equal(input.userId, 'lecturer-1');
        assert.equal(input.assignmentId, 'assignment-1');
        return { assignment: { id: 'assignment-1', max_score: 100 }, criteria: [{ id: 'criterion-1', title: 'Analysis', max_points: 100 }] };
      },
    },
  });
  const response = await f.handle(new Request(API + '/staff/assignments/assignment-1/rubric'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.criteria[0].id, 'criterion-1');
});

test('staff rubric API creates criteria only through a same-origin authorised request', async () => {
  let created;
  const f = makeApi({
    directory: { async findByIdentity() {
      return { id: 'lecturer-1', tenantId: TENANT, identitySubject: 'registry-subject', role: 'lecturer', accountStatus: 'active' };
    } },
    database: { async createAssessmentRubricCriterion(input) {
      created = input;
      return { id: 'criterion-1', title: input.title, max_points: input.maxPoints };
    } },
  });
  const response = await f.handle(new Request(API + '/staff/assignments/assignment-1/rubric', {
    method: 'POST',
    headers: { origin: 'https://campus.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ criterion_code: 'C1', title: 'Analysis', max_points: 40 }),
  }));
  assert.equal(response.status, 201);
  assert.equal(created.actorUserId, 'lecturer-1');
  assert.equal(created.maxPoints, 40);

  const crossOrigin = await f.handle(new Request(API + '/staff/assignments/assignment-1/rubric', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ criterion_code: 'C2', title: 'Other', max_points: 10 }),
  }));
  assert.equal(crossOrigin.status, 403);
});

test('partner status transition route requires same-origin and strict review fields', async () => {
  let input;
  const api = createEduBuildApi({
    tenantId: 'tenant-a', database: {},
    verifier: { async verifySession() { return { active: true, subjectId: 'subject-a', sessionId: 'session-a', tenantId: 'tenant-a', expiresAt: '2027-01-02T00:00:00.000Z' }; } },
    directory: { async findByIdentity() { return { id: 'admin-a', tenantId: 'tenant-a', identitySubject: 'subject-a', accountStatus: 'active', role: 'administrator' }; } },
    services: { async transitionInstitutionalPartner(value) { input = value; return { id: value.partnerId, partner_status: value.nextStatus }; } },
  });
  const url = 'https://campus.example/api/edu-build/v1/staff/partners/11111111-1111-4111-8111-111111111111/status';
  const blocked = await api(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ status: 'due_diligence', reason: 'Review started' }),
  }));
  assert.equal(blocked.status, 403);
  const accepted = await api(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://campus.example' },
    body: JSON.stringify({ status: 'due_diligence', reason: 'Review started' }),
  }));
  assert.equal(accepted.status, 200);
  assert.equal(input.nextStatus, 'due_diligence');
  assert.equal(input.reason, 'Review started');
  const extra = await api(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://campus.example' },
    body: JSON.stringify({ status: 'due_diligence', reason: 'Review started', arbitrary: 'ignored?' }),
  }));
  assert.equal(extra.status, 400);
});

test('institutional workplace site review route enforces same-origin and delegates authorised review', async () => {
  let input;
  const api = createEduBuildApi({
    tenantId: 'tenant-a', database: {},
    verifier: { async verifySession() { return { active: true, subjectId: 'qa-subject', sessionId: 'qa-session', tenantId: 'tenant-a', expiresAt: '2027-01-02T00:00:00.000Z' }; } },
    directory: { async findByIdentity() { return { id: 'qa-a', tenantId: 'tenant-a', identitySubject: 'qa-subject', accountStatus: 'active', role: 'quality_assurance' }; } },
    services: { async transitionInstitutionalPartnerSite(value) { input = value; return { id: value.siteId, site_status: value.nextStatus }; } },
  });
  const url = 'https://campus.example/api/edu-build/v1/staff/partner-sites/11111111-1111-4111-8111-111111111111/status';
  const blocked = await api(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://other.example' },
    body: JSON.stringify({ status: 'approved', reason: 'Review complete' }),
  }));
  assert.equal(blocked.status, 403);
  const accepted = await api(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://campus.example' },
    body: JSON.stringify({ status: 'approved', reason: 'Review complete' }),
  }));
  assert.equal(accepted.status, 200);
  assert.equal(input.nextStatus, 'approved');
  assert.equal(input.reason, 'Review complete');
});
