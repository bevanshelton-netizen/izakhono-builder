import test from 'node:test';
import assert from 'node:assert/strict';
import { convertAcceptedApplication, listAdmissions } from '../src/admissions-conversion.mjs';

const admissions = { userId: 'admissions-user', tenantId: 'tenant-a', role: 'admissions_officer' };
const registrar = { userId: 'registrar-user', tenantId: 'tenant-a', role: 'registrar' };
const student = { userId: 'student-user', tenantId: 'tenant-a', role: 'student' };

test('accepted application conversion is delegated with trusted actor and tenant context', async () => {
  const calls = [];
  const repository = { convertAcceptedApplication: async (input) => { calls.push(input); return { studentNumber: 'EBI-2027-000001' }; } };
  const result = await convertAcceptedApplication({
    principal: admissions, tenantId: 'tenant-a', applicationId: 'app-1',
    idempotencyKey: 'convert-app-0001', repository,
    clock: () => new Date('2027-01-02T03:04:05.000Z'),
  });
  assert.equal(result.studentNumber, 'EBI-2027-000001');
  assert.deepEqual(calls, [{
    tenantId: 'tenant-a', actorUserId: admissions.userId, applicationId: 'app-1',
    idempotencyKey: 'convert-app-0001', convertedAt: '2027-01-02T03:04:05.000Z',
  }]);
});

test('registrar may convert an accepted application', async () => {
  const repository = { convertAcceptedApplication: async () => ({ alreadyConverted: true }) };
  const result = await convertAcceptedApplication({
    principal: registrar, tenantId: 'tenant-a', applicationId: 'app-1',
    idempotencyKey: 'convert-app-0002', repository,
  });
  assert.equal(result.alreadyConverted, true);
});

test('students cannot convert applications', async () => {
  const repository = { convertAcceptedApplication: async () => { throw new Error('must not run'); } };
  await assert.rejects(
    convertAcceptedApplication({
      principal: student, tenantId: 'tenant-a', applicationId: 'app-1',
      idempotencyKey: 'convert-app-0003', repository,
    }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
});

test('cross-tenant conversion is rejected before repository access', async () => {
  let called = false;
  const repository = { convertAcceptedApplication: async () => { called = true; return {}; } };
  await assert.rejects(
    convertAcceptedApplication({
      principal: admissions, tenantId: 'tenant-b', applicationId: 'app-1',
      idempotencyKey: 'convert-app-0004', repository,
    }),
    (error) => error.code === 'INSTITUTION_SCOPE_DENIED',
  );
  assert.equal(called, false);
});

test('conversion requires a well-formed idempotency key', async () => {
  const repository = { convertAcceptedApplication: async () => { throw new Error('must not run'); } };
  await assert.rejects(
    convertAcceptedApplication({
      principal: admissions, tenantId: 'tenant-a', applicationId: 'app-1',
      idempotencyKey: 'short', repository,
    }),
    (error) => error.code === 'IDEMPOTENCY_KEY_INVALID',
  );
});

test('admissions queue is tenant-scoped and uses the authenticated staff identity', async () => {
  const calls = [];
  const repository = { listAdmissions: async (input) => { calls.push(input); return [{ application_number: 'APP-001' }]; } };
  const result = await listAdmissions({ principal: admissions, tenantId: 'tenant-a', repository });
  assert.equal(result[0].application_number, 'APP-001');
  assert.deepEqual(calls, [{ tenantId: 'tenant-a', actorUserId: admissions.userId }]);
});

test('non-admissions student cannot list institutional applications', async () => {
  const repository = { listAdmissions: async () => { throw new Error('must not run'); } };
  await assert.rejects(
    listAdmissions({ principal: student, tenantId: 'tenant-a', repository }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
});
