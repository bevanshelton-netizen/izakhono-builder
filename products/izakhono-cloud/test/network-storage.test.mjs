import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateNetworkIntent, createVolumeIntent, normalizePrivateNetworkSpec, normalizeVolumeSpec, planVolume } from '../runtime/resource-model.mjs';

test('private network intent is tenant-scoped and non-public by default', () => {
  const intent = createPrivateNetworkIntent({
    tenantId: 'tenant_demo', projectId: 'project_demo',
    spec: { name: 'private-app', region: 'za-jhb-1', zone: 'za-jhb-1a', cidr_ipv4: '10.20.0.0/24', mtu: 1500 }
  });
  assert.equal(intent.type, 'network.private');
  assert.equal(intent.spec.isolation, 'tenant');
  assert.equal(intent.public_live, false);
  assert.match(intent.intent_hash, /^[a-f0-9]{64}$/);
});

test('private network rejects invalid CIDR and unsafe MTU', () => {
  assert.throws(() => normalizePrivateNetworkSpec({ name: 'bad', region: 'za-jhb-1', zone: 'za-jhb-1a', cidr_ipv4: '10.20.0.0/99' }), { code: 'INVALID_NETWORK_SPEC' });
  assert.throws(() => normalizePrivateNetworkSpec({ name: 'bad', region: 'za-jhb-1', zone: 'za-jhb-1a', cidr_ipv4: '10.20.0.0/24', mtu: 10000 }), { code: 'INVALID_NETWORK_SPEC' });
});

test('volume intent defaults to encryption and refuses public exposure', () => {
  const intent = createVolumeIntent({
    tenantId: 'tenant_demo', projectId: 'project_demo',
    spec: { name: 'data', region: 'za-jhb-1', zone: 'za-jhb-1a', size_gib: 100 }
  });
  assert.equal(intent.type, 'storage.volume');
  assert.equal(intent.spec.encrypted, true);
  assert.equal(intent.spec.multi_attach, false);
  assert.equal(intent.public_live, false);
});

test('volume planning requires verified zone storage inventory', () => {
  const intent = createVolumeIntent({
    tenantId: 'tenant_demo', projectId: 'project_demo',
    spec: { name: 'data', region: 'za-jhb-1', zone: 'za-jhb-1a', size_gib: 100 }
  });
  assert.equal(planVolume(intent, {}).status, 'capacity_unverified');
  assert.equal(planVolume(intent, { zones: { 'za-jhb-1/za-jhb-1a': { verified: true, available_storage_gib: 50 } } }).status, 'insufficient_capacity');
  const plan = planVolume(intent, { zones: { 'za-jhb-1/za-jhb-1a': { verified: true, provider: 'proxmox-ve', available_storage_gib: 500 } } });
  assert.equal(plan.accepted, true);
  assert.equal(plan.mutation_performed, false);
});
