import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryCloudJobStore, submitInstanceJob, beginInstanceProvisioning } from '../runtime/job-engine.mjs';
import { createResourceIntent } from '../runtime/resource-model.mjs';

const spec = { name: 'cloud-test', image: 'ubuntu-24-04', region: 'za-jhb-1', zone: 'za-jhb-1a', vcpu: 2, memory_mib: 4096, disk_gib: 40 };
const capacity = { zones: { 'za-jhb-1/za-jhb-1a': { verified: true, health_status: 'healthy', provider: 'proxmox-ve', provider_node: 'owned-node-a', available: { vcpu: 16, memory_mib: 32768, disk_gib: 500 } } } };
function intent() { return createResourceIntent({ tenantId: 'org_test', projectId: 'project_test', spec }); }

test('queues only against verified healthy capacity and does not provision', () => {
  const store = createMemoryCloudJobStore();
  const planned = submitInstanceJob({ store, intent: intent(), inventory: {}, idempotencyKey: 'cloud-request-0001' });
  assert.equal(planned.accepted, false);
  const queued = submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0002' });
  assert.equal(queued.accepted, true);
  assert.equal(queued.job.status, 'queued');
  assert.equal(queued.mutation_performed, false);
});

test('idempotency replays same request and rejects same key with different intent', () => {
  const store = createMemoryCloudJobStore();
  const first = submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0003' });
  const replay = submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0003' });
  assert.equal(replay.created, false);
  assert.equal(replay.job.id, first.job.id);
  const different = createResourceIntent({ tenantId: 'org_test', projectId: 'project_test', spec: { ...spec, vcpu: 4 } });
  assert.throws(() => submitInstanceJob({ store, intent: different, inventory: capacity, idempotencyKey: 'cloud-request-0003' }), { message: 'IDEMPOTENCY_KEY_REQUEST_CONFLICT' });
});

test('job reads and events are tenant-scoped and transitions use versions', () => {
  const store = createMemoryCloudJobStore();
  const queued = submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0004' });
  assert.equal(store.get(queued.job.id, 'other-org'), null);
  assert.equal(store.listEvents(queued.job.id, 'other-org').length, 0);
  const running = store.transition(queued.job.id, 'org_test', queued.job.version, 'running');
  assert.throws(() => store.transition(queued.job.id, 'org_test', queued.job.version, 'failed'), { message: 'JOB_VERSION_CONFLICT' });
  assert.throws(() => store.transition(queued.job.id, 'org_test', running.version, 'queued'), { message: 'INVALID_JOB_TRANSITION' });
});

test('provider submission requires owner approval and an atomic capacity lease', async () => {
  const store = createMemoryCloudJobStore();
  const instance = intent();
  const queued = submitInstanceJob({ store, intent: instance, inventory: capacity, idempotencyKey: 'cloud-request-0005' });
  const provider = { provider: 'proxmox-ve', async createInstance() { return { task: 'UPID:demo' }; } };
  await assert.rejects(beginInstanceProvisioning({
    store, jobId: queued.job.id, organizationId: 'org_test', intent: instance, inventory: capacity,
    provider, providerNode: 'owned-node-a', templateVmid: 9000, vmid: 120,
    approval: { enabled: true, ownerApproved: false },
    reserveCapacity: async () => ({ reserved: true, reservation_id: 'lease-1' }),
    releaseCapacity: async () => {}
  }), { message: 'OWNER_APPROVAL_REQUIRED' });
  const result = await beginInstanceProvisioning({
    store, jobId: queued.job.id, organizationId: 'org_test', intent: instance, inventory: capacity,
    provider, providerNode: 'owned-node-a', templateVmid: 9000, vmid: 120,
    approval: { enabled: true, ownerApproved: true, providerApprovalToken: 'approval', providerIdempotencyKey: 'provider-request-0001' },
    reserveCapacity: async () => ({ reserved: true, reservation_id: 'lease-1' }),
    releaseCapacity: async () => {}
  });
  assert.equal(result.status, 'waiting_provider');
  assert.equal(result.provider_task_ref, 'UPID:demo');
});
