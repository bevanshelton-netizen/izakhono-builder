import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildPostgres } from '../src/postgres.mjs';

function poolFixture({ rows = [], failAt = null } = {}) {
  const calls = [];
  let released = 0;
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (failAt && sql.includes(failAt)) throw new Error('simulated database failure');
      return { rows };
    },
    release() { released += 1; },
  };
  return {
    calls,
    get released() { return released; },
    pool: { async connect() { return client; } },
  };
}

test('tenant context is transaction-local, parameterised and connection is released', async () => {
  const f = poolFixture();
  const db = new EduBuildPostgres(f.pool);
  const result = await db.withTenantContext(
    { tenantId: 'institution-tenant', userId: 'user-123' },
    async (client) => {
      await client.query('SELECT 42');
      return 'ok';
    },
  );
  assert.equal(result, 'ok');
  assert.equal(f.calls[0].sql, 'BEGIN');
  assert.deepEqual(f.calls[1], {
    sql: "SELECT set_config('app.tenant_id', $1, true)",
    values: ['institution-tenant'],
  });
  assert.deepEqual(f.calls[2], {
    sql: "SELECT set_config('app.user_id', $1, true)",
    values: ['user-123'],
  });
  assert.equal(f.calls.at(-1).sql, 'COMMIT');
  assert.equal(f.released, 1);
});

test('missing tenant context is rejected before opening a connection', async () => {
  const f = poolFixture();
  const db = new EduBuildPostgres(f.pool);
  await assert.rejects(db.withTenantContext({ tenantId: '' }, async () => null), TypeError);
  assert.equal(f.calls.length, 0);
  assert.equal(f.released, 0);
});

test('failed operation rolls back and releases the connection', async () => {
  const f = poolFixture({ failAt: 'SELECT broken' });
  const db = new EduBuildPostgres(f.pool);
  await assert.rejects(
    db.withTenantContext({ tenantId: 'institution-tenant' }, (client) => client.query('SELECT broken')),
    /simulated database failure/,
  );
  assert.equal(f.calls.at(-1).sql, 'ROLLBACK');
  assert.equal(f.released, 1);
});

test('institutional directory lookup is tenant-scoped and returns the database role', async () => {
  const row = {
    id: 'user-123',
    tenant_id: 'institution-tenant',
    identity_subject: 'registry-subject-123',
    role: 'registrar',
    account_status: 'active',
  };
  const user = {
    id: 'user-123',
    tenantId: 'institution-tenant',
    identitySubject: 'registry-subject-123',
    role: 'registrar',
    accountStatus: 'active',
  };
  const f = poolFixture({ rows: [row] });
  const db = new EduBuildPostgres(f.pool);
  const result = await db.findByIdentity({
    tenantId: 'institution-tenant',
    identitySubject: 'registry-subject-123',
  });
  assert.deepEqual(result, user);
  const query = f.calls.find((call) => call.sql.includes('FROM edu_build.users'));
  assert.deepEqual(query.values, ['institution-tenant', 'registry-subject-123']);
  assert.match(query.sql, /tenant_id = \$1 AND identity_subject = \$2/);
});

test('public catalogue query requires publication evidence and current regulatory approval', async () => {
  const f = poolFixture({ rows: [{
    id: 'programme-1',
    programme_code: 'SC-001',
    title: 'Short Course',
    offering_type: 'short_course',
    approval_state: 'not_applicable',
    approval_authority: null,
    approval_reference: null,
    publication_verified: true,
  }] });
  const db = new EduBuildPostgres(f.pool);
  const rows = await db.listPublicCatalogue('institution-tenant');
  const query = f.calls.find((call) => call.sql.includes('FROM edu_build.programmes'));
  assert.match(query.sql, /publication_evidence_key IS NOT NULL/);
  assert.match(query.sql, /approval_state = 'verified_approved'/);
  assert.deepEqual(query.values, ['institution-tenant']);
  assert.equal(rows[0].publication_verified, true);
  assert.equal(Object.hasOwn(rows[0], 'approval_evidence_key'), false);
  assert.equal(Object.hasOwn(rows[0], 'publication_evidence_key'), false);
});

test('programme detail lookup is parameterised by tenant and programme code', async () => {
  const f = poolFixture({ rows: [] });
  const db = new EduBuildPostgres(f.pool);
  assert.equal(await db.getPublicProgramme('institution-tenant', 'SC-001'), null);
  const query = f.calls.find((call) => call.sql.includes('FROM edu_build.programmes'));
  assert.deepEqual(query.values, ['institution-tenant', 'SC-001']);
});


test('applicant application lookup is scoped by tenant, application and authenticated user', async () => {
  const f = poolFixture({ rows: [{
    id: 'app-1',
    applicant_user_id: 'user-1',
    application_status: 'documents_required',
    privacy_notice_version: 'approved-v1',
    privacy_acknowledged_at: '2026-12-30T00:00:00.000Z',
  }] });
  const db = new EduBuildPostgres(f.pool);
  const application = await db.getApplicationForApplicant({
    tenantId: 'institution-tenant',
    applicationId: 'app-1',
    applicantUserId: 'user-1',
  });
  assert.deepEqual(application, {
    id: 'app-1',
    applicantUserId: 'user-1',
    applicationStatus: 'documents_required',
    privacyNoticeVersion: 'approved-v1',
    consentAt: '2026-12-30T00:00:00.000Z',
  });
  const query = f.calls.find((call) => call.sql.includes('FROM edu_build.applications'));
  assert.deepEqual(query.values, ['institution-tenant', 'app-1', 'user-1']);
});

test('application document metadata insert never returns its private object key', async () => {
  const client = {
    async query(sql, values) {
      assert.match(sql, /INSERT INTO edu_build\.application_documents/);
      assert.equal(values[3], 'edu-build/tenant-a/private-object');
      return { rows: [{ id: 'doc-1' }] };
    },
  };
  const db = new EduBuildPostgres({ async connect() { throw new Error('not used'); } });
  const result = await db.createApplicationDocument(client, {
    tenantId: 'tenant-a', applicationId: 'app-1', documentType: 'identity_document',
    objectKey: 'edu-build/tenant-a/private-object', sha256: 'a'.repeat(64),
    mediaType: 'application/pdf', fileSizeBytes: 100, verificationStatus: 'pending',
    createdAt: '2026-12-30T00:00:00.000Z',
  });
  assert.deepEqual(result, { id: 'doc-1' });
  assert.equal(Object.hasOwn(result, 'objectKey'), false);
});

test('document access context returns ownership and assigned reviewer without public URLs', async () => {
  const f = poolFixture({ rows: [{
    document_id: 'doc-1',
    object_key: 'edu-build/tenant-a/private-object',
    verification_status: 'pending',
    application_id: 'app-1',
    applicant_user_id: 'applicant-1',
    assigned_admissions_user_id: 'admissions-1',
  }] });
  const db = new EduBuildPostgres(f.pool);
  const context = await db.getDocumentAccessContext({
    tenantId: 'tenant-a', documentId: 'doc-1', userId: 'admissions-1',
  });
  assert.deepEqual(context, {
    document: { id: 'doc-1', objectKey: 'edu-build/tenant-a/private-object', verificationStatus: 'pending' },
    application: { id: 'app-1', applicantUserId: 'applicant-1' },
    assignedStaffUserIds: ['admissions-1'],
  });
  assert.equal(Object.hasOwn(context.document, 'url'), false);
});
