import test from 'node:test';
import assert from 'node:assert/strict';
import { createResourceIntent, normalizeInstanceSpec, planInstance, assertMutationApproval } from '../runtime/resource-model.mjs';

const spec = { name: 'sandbox-api', image: 'ubuntu-24-04', region: 'za-jhb-1', zone: 'za-jhb-1a', vcpu: 2, memory_mib: 4096, disk_gib: 40 };

test('creates a provider-neutral resource intent without binding NODE01 to infrastructure', () => {
  const intent = createResourceIntent({ tenantId: 'tenant_demo', projectId: 'project_demo', spec });
  assert.equal(intent.logical_node_id, 'NODE01');
  assert.equal(intent.identity_type, 'software-runtime');
  assert.equal(intent.runtime_host, null);
  assert.equal(intent.runtime_host_is_separate, true);
  assert.equal(intent.provider, null);
  assert.equal(intent.provider_resource_id, null);
  assert.equal(intent.state, 'planned');
  assert.equal(intent.public_live, false);
  assert.match(intent.intent_hash, /^[a-f0-9]{64}$/);
});

test('rejects unsafe or out-of-range instance specifications', () => {
  assert.throws(() => normalizeInstanceSpec({ ...spec, name: '../escape' }), { code: 'INVALID_INSTANCE_SPEC' });
  assert.throws(() => normalizeInstanceSpec({ ...spec, vcpu: 0 }), { code: 'INVALID_INSTANCE_SPEC' });
  assert.throws(() => normalizeInstanceSpec({ ...spec, memory_mib: 128 }), { code: 'INVALID_INSTANCE_SPEC' });
});

test('planning fails closed when the zone has no verified capacity', () => {
  const intent = createResourceIntent({ tenantId: 't1', projectId: 'p1', spec });
  const plan = planInstance(intent, {});
  assert.equal(plan.accepted, false);
  assert.equal(plan.status, 'capacity_unverified');
});

test('planning returns a non-mutating reservation only against sufficient inventory', () => {
  const intent = createResourceIntent({ tenantId: 't1', projectId: 'p1', spec });
  const plan = planInstance(intent, { zones: { 'za-jhb-1/za-jhb-1a': { provider: 'proxmox-ve', provider_node: 'compute-a', verified: true, health_status: 'healthy', available: { vcpu: 16, memory_mib: 32768, disk_gib: 500 } } } });
  assert.equal(plan.accepted, true);
  assert.equal(plan.mutation_performed, false);
  assert.equal(plan.requires_owner_approval, true);
});

test('mutation authorization requires enabled flag, owner token, idempotency and allowlisted target', () => {
  const args = { enabled: true, configuredToken: 'owner-secret', suppliedToken: 'owner-secret', idempotencyKey: 'request-00000001', allowedTarget: ['compute-a'], target: 'compute-a' };
  assert.equal(assertMutationApproval(args), true);
  assert.throws(() => assertMutationApproval({ ...args, enabled: false }), { message: 'CLOUD_MUTATIONS_DISABLED' });
  assert.throws(() => assertMutationApproval({ ...args, suppliedToken: 'wrong' }), { message: 'OWNER_APPROVAL_REQUIRED' });
  assert.throws(() => assertMutationApproval({ ...args, idempotencyKey: 'short' }), { message: 'VALID_IDEMPOTENCY_KEY_REQUIRED' });
  assert.throws(() => assertMutationApproval({ ...args, target: 'unlisted' }), { message: 'TARGET_NOT_ALLOWLISTED' });
});
