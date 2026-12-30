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
