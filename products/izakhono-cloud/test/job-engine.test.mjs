import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryCloudJobStore, submitInstanceJob, beginInstanceProvisioning, advanceInstanceProvisioning } from '../runtime/job-engine.mjs';
import { createResourceIntent } from '../runtime/resource-model.mjs';

const spec = { name: 'cloud-test', image: 'ubuntu-24-04', region: 'za-jhb-1', zone: 'za-jhb-1a', vcpu: 2, memory_mib: 4096, disk_gib: 40 };
const capacity = { zones: { 'za-jhb-1/za-jhb-1a': { verified: true, health_status: 'healthy', provider: 'proxmox-ve', provider_node: 'owned-node-a', available: { vcpu: 16, memory_mib: 32768, disk_gib: 500 } } } };
function intent() { return createResourceIntent({ tenantId: 'org_test', projectId: 'project_test', spec }); }

test('queues only against verified healthy capacity and does not provision', async () => {
  const store = createMemoryCloudJobStore();
  const planned = await submitInstanceJob({ store, intent: intent(), inventory: {}, idempotencyKey: 'cloud-request-0001' });
  assert.equal(planned.accepted, false);
  const queued = await submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0002' });
  assert.equal(queued.accepted, true);
  assert.equal(queued.job.status, 'queued');
  assert.equal(queued.mutation_performed, false);
});

test('idempotency replays same request and rejects same key with different intent', async () => {
  const store = createMemoryCloudJobStore();
  const first = await submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0003' });
  const replay = await submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0003' });
  assert.equal(replay.created, false);
  assert.equal(replay.job.id, first.job.id);
  const different = createResourceIntent({ tenantId: 'org_test', projectId: 'project_test', spec: { ...spec, vcpu: 4 } });
  await assert.rejects(submitInstanceJob({ store, intent: different, inventory: capacity, idempotencyKey: 'cloud-request-0003' }), { message: 'IDEMPOTENCY_KEY_REQUEST_CONFLICT' });
});

test('job reads and events are tenant-scoped and transitions use versions', async () => {
  const store = createMemoryCloudJobStore();
  const queued = await submitInstanceJob({ store, intent: intent(), inventory: capacity, idempotencyKey: 'cloud-request-0004' });
  assert.equal(store.get(queued.job.id, 'other-org'), null);
  assert.equal(store.listEvents(queued.job.id, 'other-org').length, 0);
  const running = store.transition(queued.job.id, 'org_test', queued.job.version, 'running');
  assert.throws(() => store.transition(queued.job.id, 'org_test', queued.job.version, 'failed'), { message: 'JOB_VERSION_CONFLICT' });
  assert.throws(() => store.transition(queued.job.id, 'org_test', running.version, 'queued'), { message: 'INVALID_JOB_TRANSITION' });
});

test('provider submission requires owner approval and an atomic capacity lease', async () => {
  const store = createMemoryCloudJobStore();
  const instance = intent();
  const queued = await submitInstanceJob({ store, intent: instance, inventory: capacity, idempotencyKey: 'cloud-request-0005' });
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

test('clone and configure provider tasks must both finish before job success', async () => {
  const store = createMemoryCloudJobStore();
  const instance = intent();
  const queued = await submitInstanceJob({ store, intent: instance, inventory: capacity, idempotencyKey: 'cloud-request-0011' });
  const provider = {
    provider: 'proxmox-ve',
    async createInstance() { return { task: 'UPID:clone' }; },
    async getTaskStatus(node, taskRef) { return { status: 'stopped', exitstatus: 'OK', taskRef }; },
    async configureInstance() { return { task: 'UPID:config' }; }
  };
  const approval = { enabled: true, ownerApproved: true, providerApprovalToken: 'approval', providerIdempotencyKey: 'provider-request-0011', configureIdempotencyKey: 'provider-config-0011' };
  let job = await beginInstanceProvisioning({
    store, jobId: queued.job.id, organizationId: 'org_test', intent: instance, inventory: capacity,
    provider, providerNode: 'owned-node-a', templateVmid: 9000, vmid: 131, approval,
    reserveCapacity: async () => ({ reserved: true, reservation_id: 'lease-11' }),
    releaseCapacity: async () => {}
  });
  assert.equal(job.status, 'waiting_provider');
  job = await advanceInstanceProvisioning({
    store, jobId: job.id, organizationId: 'org_test', provider, providerNode: 'owned-node-a',
    vmid: 131, intent: instance, approval, releaseCapacity: async () => {}, commitCapacity: async () => {}
  });
  assert.equal(job.status, 'configuring');
  job = await advanceInstanceProvisioning({
    store, jobId: job.id, organizationId: 'org_test', provider, providerNode: 'owned-node-a',
    vmid: 131, intent: instance, approval, releaseCapacity: async () => {}, commitCapacity: async () => {}
  });
  assert.equal(job.status, 'succeeded');
});

test('failed provider task retains capacity until reconciliation', async () => {
  const store = createMemoryCloudJobStore();
  const instance = intent();
  const queued = await submitInstanceJob({ store, intent: instance, inventory: capacity, idempotencyKey: 'cloud-request-0012' });
  const provider = {
    provider: 'proxmox-ve',
    async createInstance() { return { task: 'UPID:bad-clone' }; },
    async getTaskStatus() { return { status: 'stopped', exitstatus: 'ERROR: clone failed' }; }
  };
  const job = await beginInstanceProvisioning({
    store, jobId: queued.job.id, organizationId: 'org_test', intent: instance, inventory: capacity,
    provider, providerNode: 'owned-node-a', templateVmid: 9000, vmid: 132,
    approval: { enabled: true, ownerApproved: true, providerApprovalToken: 'approval', providerIdempotencyKey: 'provider-request-0012' },
    reserveCapacity: async () => ({ reserved: true, reservation_id: 'lease-12' }),
    releaseCapacity: async () => {}
  });
  let released = false;
  const failed = await advanceInstanceProvisioning({
    store, jobId: job.id, organizationId: 'org_test', provider, providerNode: 'owned-node-a',
    vmid: 132, intent: instance, approval: { enabled: true, ownerApproved: true },
    releaseCapacity: async () => { released = true; }
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.result.capacity_retained_for_reconciliation, true);
  assert.equal(released, false);
});
