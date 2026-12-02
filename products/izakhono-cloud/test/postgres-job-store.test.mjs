import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresCloudJobStore } from '../runtime/postgres-job-store.mjs';

function fakePool() {
  const calls = [];
  const job = {
    id: 'job_abc', organization_id: 'org_test', project_id: 'project_test', resource_id: 'res_test',
    operation: 'compute.instance.create', idempotency_key: 'cloud-request-0010', request_hash: '',
    status: 'queued', attempts: 0, provider_task_ref: null, provider_resource_id: null,
    result_json: {}, error_code: null, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', version: 1
  };
  const client = {
    async query(sql, params=[]) {
      calls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes("set_config('app.tenant_id'")) return { rows: [] };
      if (sql.includes('INSERT INTO cloud_jobs')) return { rows: [{ ...job, request_hash: params[6] }] };
      if (sql.includes('INSERT INTO cloud_job_events')) return { rows: [] };
      if (sql.includes('SELECT * FROM cloud_jobs WHERE id=$1 AND organization_id=$2 FOR UPDATE')) return { rows: [{ ...job }] };
      if (sql.includes('UPDATE cloud_jobs SET')) return { rows: [{ ...job, status: params[3], version: 2, provider_task_ref: params[5] }] };
      if (sql.includes('SELECT * FROM cloud_jobs WHERE id=$1 AND organization_id=$2')) return { rows: [{ ...job }] };
      return { rows: [] };
    },
    release() { calls.push({ release: true }); }
  };
  return { calls, pool: { async connect() { return client; }, async query() { return { rows: [] }; } } };
}

test('PostgreSQL store sets tenant context and writes job plus event transactionally', async () => {
  const fake = fakePool();
  const store = createPostgresCloudJobStore(fake.pool);
  const created = await store.create({
    organizationId: 'org_test', projectId: 'project_test', resourceId: 'res_test',
    operation: 'compute.instance.create', idempotencyKey: 'cloud-request-0010',
    request: { spec: { vcpu: 2 } }
  });
  assert.equal(created.created, true);
  assert.equal(created.job.status, 'queued');
  assert.ok(fake.calls.some(call => String(call.sql).includes("set_config('app.tenant_id'")));
  assert.ok(fake.calls.some(call => String(call.sql).includes('INSERT INTO cloud_job_events')));
  assert.equal(fake.calls[0].sql, 'BEGIN');
  assert.equal(fake.calls.at(-2).sql, 'COMMIT');
});

test('PostgreSQL store uses version-checked tenant-scoped state transitions', async () => {
  const fake = fakePool();
  const store = createPostgresCloudJobStore(fake.pool);
  const updated = await store.transition('job_abc', 'org_test', 1, 'running', { attempts: 1 });
  assert.equal(updated.status, 'running');
  assert.equal(updated.version, 2);
  const update = fake.calls.find(call => String(call.sql).includes('UPDATE cloud_jobs SET'));
  assert.ok(update.sql.includes('WHERE id=$1 AND organization_id=$2 AND version=$3'));
  assert.equal(update.params[1], 'org_test');
  assert.equal(update.params[3], 'running');
});

test('PostgreSQL store rejects unsupported patch fields before SQL mutation', async () => {
  const fake = fakePool();
  const store = createPostgresCloudJobStore(fake.pool);
  await assert.rejects(store.transition('job_abc', 'org_test', 1, 'running', { ownerToken: 'secret' }), { message: 'JOB_PATCH_FIELD_NOT_ALLOWED' });
  assert.equal(fake.calls.length, 0);
});
