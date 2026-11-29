import assert from 'node:assert/strict';
import { createCloudPostgresStore, createIdempotencyRequestHash } from './postgres-store.mjs';

function fakePool({ failAt = -1, membershipRows = [] } = {}) {
  const calls = [];
  let count = 0;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      const current = count++;
      if (current === failAt) throw new Error('simulated database failure');
      if (sql.includes('INSERT INTO cloud_tenants')) return { rows: [{ id: 'tenant-1', slug: params[0], name: params[1], status: 'active' }] };
      if (sql.includes('INSERT INTO cloud_projects')) return { rows: [{ id: 'project-1', tenant_id: params[0], slug: params[1], name: params[2], status: 'active' }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: 'RELEASE', params: [] }); }
  };
  return {
    calls,
    async connect() { return client; },
    async query(sql, params) { calls.push({ sql, params }); return { rows: membershipRows }; }
  };
}

const pool = fakePool();
const store = createCloudPostgresStore(pool);
const tenant = await store.createTenant({ slug: 'izakhono-demo', name: 'IZAKHONO Demo', actorPrincipalId: 'principal-1' });
assert.equal(tenant.id, 'tenant-1');
assert.equal(pool.calls[0].sql, 'BEGIN');
assert.match(pool.calls[1].sql, /INSERT INTO cloud_tenants/);
assert.match(pool.calls[2].sql, /INSERT INTO cloud_audit_events/);
assert.equal(pool.calls[3].sql, 'COMMIT');
assert.equal(pool.calls[4].sql, 'RELEASE');

const projectPool = fakePool();
const projectStore = createCloudPostgresStore(projectPool);
const project = await projectStore.createProject({ tenantId: 'tenant-1', slug: 'website', name: 'Website', actorPrincipalId: 'principal-1' });
assert.equal(project.id, 'project-1');
assert.match(projectPool.calls[2].sql, /INSERT INTO cloud_environments/);
assert.match(projectPool.calls[3].sql, /INSERT INTO cloud_audit_events/);
assert.equal(projectPool.calls[4].sql, 'COMMIT');

const failedPool = fakePool({ failAt: 1 });
await assert.rejects(
  createCloudPostgresStore(failedPool).createTenant({ slug: 'failure', name: 'Failure', actorPrincipalId: 'principal-1' }),
  /simulated database failure/
);
assert.ok(failedPool.calls.some(call => call.sql === 'ROLLBACK'));

const membershipPool = fakePool({ membershipRows: [{ membership_id: 'm1', role: 'developer', tenant_id: 'tenant-1', project_id: 'project-1' }] });
const membership = await createCloudPostgresStore(membershipPool).resolveMembership({
  principalId: 'principal-1', tenantId: 'tenant-1', projectId: 'project-1', allowedRoles: ['developer']
});
assert.equal(membership.role, 'developer');
assert.match(membershipPool.calls[0].sql, /m\.tenant_id = \$2/);
assert.match(membershipPool.calls[0].sql, /p\.id = \$3/);

assert.equal(createIdempotencyRequestHash({ a: 1 }), createIdempotencyRequestHash({ a: 1 }));
assert.notEqual(createIdempotencyRequestHash({ a: 1 }), createIdempotencyRequestHash({ a: 2 }));
await assert.rejects(
  store.createTenant({ slug: 'Bad Slug', name: 'Bad', actorPrincipalId: 'principal-1' }),
  /slug must be/
);

console.log('SUPER CLOUD PostgreSQL store contract tests passed');
