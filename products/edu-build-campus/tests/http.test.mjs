import test from 'node:test';
import assert from 'node:assert/strict';
import { createEduBuildApi } from '../src/http.mjs';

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
  assert.equal(decisionInput.actorUserId, 'staff-1');
  assert.equal(decisionInput.applicationId, 'app-1');
});

test('unknown API routes return a stable not-found response', async () => {
  const f = makeApi();
  const response = await f.handle(new Request(API + '/not-a-route'));
  assert.equal(response.status, 404);
});
