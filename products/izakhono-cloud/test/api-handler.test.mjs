import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudApiHandler } from '../api/handler.mjs';
import { createMemoryCloudJobStore } from '../runtime/job-engine.mjs';

const snapshot = { zones: { 'za-jhb-1/za-jhb-1a': {
  verified: true, health_status: 'healthy', provider: 'proxmox-ve', provider_node: 'internal-node-a',
  available: { vcpu: 8, memory_mib: 16384, disk_gib: 200 },
  available_storage_gib: 200, available_networks: 8, allocated_cidrs: ['10.30.0.0/24']
} } };
const principal = { organizationId: 'org_test', subject: 'user_test', roles: ['cloud:read','cloud:write'], projectIds: ['project_test'] };
function makeHandler(overrides = {}) {
  return createCloudApiHandler({
    authenticate: async () => principal,
    jobStore: createMemoryCloudJobStore(),
    inventoryProvider: { async getSnapshot() { return snapshot; }, async listRegions() { return [{ id: 'za-jhb-1', status: 'planned' }]; } },
    ...overrides
  });
}
function request(path, method='GET', body, headers={}) {
  return new Request(`https://cloud-api.example${path}`, {
    method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}
const instanceBody = { project_id: 'project_test', name: 'api-sandbox', image: 'ubuntu-24-04', region: 'za-jhb-1', zone: 'za-jhb-1a', vcpu: 2, memory_mib: 4096, disk_gib: 40 };

test('health endpoint explicitly reports this as non-production software foundation', async () => {
  const response = await makeHandler()(request('/health'));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.production_live, false);
  assert.equal(body.provisioning_enabled, false);
});

test('instance planning is authenticated and never provisions', async () => {
  const handler = makeHandler();
  const response = await handler(request('/v1/instances/plan', 'POST', instanceBody));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, 'plan_ready');
  assert.equal(body.mutation_performed, false);
  assert.equal(Object.hasOwn(body, 'provider_node'), false);
});

test('instance submission queues a tenant job but does not start provider execution', async () => {
  const handler = makeHandler();
  const response = await handler(request('/v1/instances', 'POST', instanceBody, { 'idempotency-key': 'api-request-000001' }));
  const body = await response.json();
  assert.equal(response.status, 202);
  assert.equal(body.job.status, 'queued');
  assert.equal(body.provisioning_started, false);
  assert.equal(Object.hasOwn(body.job, 'idempotency_key'), false);
});

test('API rejects projects outside authenticated principal scope', async () => {
  const handler = makeHandler();
  const response = await handler(request('/v1/instances/plan', 'POST', { ...instanceBody, project_id: 'other-project' }));
  assert.equal(response.status, 403);
});

test('API rejects unauthenticated access and returns no internal details', async () => {
  const handler = makeHandler({ authenticate: async () => { throw new Error('private auth failure detail'); } });
  const response = await handler(request('/v1/catalog'));
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.deepEqual(body, { error: 'UNAUTHENTICATED' });
});
