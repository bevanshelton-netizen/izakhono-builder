import assert from 'node:assert/strict';
import {
  NODE01_ID,
  createMockRuntimeProvider,
  createRuntimeProviderRegistry,
  provisionRuntimeBinding,
  validateRuntimeBinding,
  inspectRuntimeBinding,
} from './node-runtime-adapter.mjs';

const registry = createRuntimeProviderRegistry({ mock: createMockRuntimeProvider() });
assert.deepEqual(registry.names(), ['mock']);

const provisioned = await provisionRuntimeBinding({ registry, providerName: 'mock', profile: 'test' });
assert.equal(provisioned.binding.logicalNodeId, NODE01_ID);
assert.equal(provisioned.binding.identityType, 'software-runtime');
assert.equal(provisioned.binding.runtimeHostIsSeparate, true);
assert.notEqual(provisioned.binding.resourceId, NODE01_ID);
assert.notEqual(provisioned.binding.locator, NODE01_ID);
assert.equal(provisioned.eligible, false);
assert.ok(provisioned.validationErrors.includes('runtime-binding-not-verified'));

const identityTamper = { ...provisioned.binding, logicalNodeId: 'mock-execution-resource-001' };
assert.ok(validateRuntimeBinding(identityTamper).includes('logical-node-id-must-be-NODE01'));

const hostConflation = { ...provisioned.binding, runtimeHostIsSeparate: false };
assert.ok(validateRuntimeBinding(hostConflation).includes('runtime-host-must-be-separate'));

const noProvider = createRuntimeProviderRegistry();
await assert.rejects(
  provisionRuntimeBinding({ registry: noProvider, providerName: 'cloud-provider', ownerApproved: true }),
  /runtime-provider-not-configured/,
);

const realProvider = {
  kind: 'external',
  async provision() { throw new Error('must-not-run-without-owner-approval'); },
  async inspect() { return { reachable: true, verified: true, state: 'ready' }; },
};
const guardedRegistry = createRuntimeProviderRegistry({ external: realProvider });
await assert.rejects(
  provisionRuntimeBinding({ registry: guardedRegistry, providerName: 'external' }),
  /owner-approval-required-for-real-provisioning/,
);

const observed = await inspectRuntimeBinding({ registry, binding: provisioned.binding });
assert.equal(observed.status, 'blocked');
assert.equal(observed.observation.reachable, false);
console.log('NODE01 runtime-provider adapter tests passed');
