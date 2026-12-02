/**
 * IZAKHONO NODE01 runtime-provider adapter contract.
 *
 * NODE01 is the stable software identity. Provider resources are separate,
 * replaceable execution environments. This module never provisions real
 * infrastructure unless an explicitly configured provider and owner approval
 * are both supplied by the caller.
 */

export const NODE01_ID = 'NODE01';
export const RUNTIME_BINDING_CONTRACT = 'izakhono.node-runtime-binding/v1';

export function validateRuntimeBinding(binding) {
  const errors = [];
  if (!binding || typeof binding !== 'object') return ['binding-required'];
  if (binding.contract !== RUNTIME_BINDING_CONTRACT) errors.push('invalid-binding-contract');
  if (binding.logicalNodeId !== NODE01_ID) errors.push('logical-node-id-must-be-NODE01');
  if (binding.identityType !== 'software-runtime') errors.push('identity-type-must-be-software-runtime');
  if (binding.runtimeHostIsSeparate !== true) errors.push('runtime-host-must-be-separate');
  if (!binding.provider || typeof binding.provider !== 'string') errors.push('provider-required');
  if (!binding.resourceId || typeof binding.resourceId !== 'string' || binding.resourceId === NODE01_ID) errors.push('separate-resource-id-required');
  if (!binding.locator || typeof binding.locator !== 'string' || binding.locator === NODE01_ID) errors.push('separate-runtime-locator-required');
  if (binding.verified !== true) errors.push('runtime-binding-not-verified');
  const verifiedAt = Date.parse(binding.verifiedAt || '');
  if (!Number.isFinite(verifiedAt)) errors.push('runtime-verification-timestamp-required');
  else if (Date.now() - verifiedAt > 24 * 60 * 60 * 1000 || verifiedAt > Date.now() + 60_000) errors.push('runtime-verification-stale');
  return errors;
}

export function createRuntimeProviderRegistry(providers = {}) {
  const registry = new Map(Object.entries(providers));
  return {
    names: () => [...registry.keys()],
    get: (name) => registry.get(name) || null,
    register: (name, adapter) => {
      if (!name || !adapter || typeof adapter.provision !== 'function' || typeof adapter.inspect !== 'function') {
        throw new Error('invalid-runtime-provider-adapter');
      }
      registry.set(name, adapter);
    },
  };
}

export function createMockRuntimeProvider() {
  return {
    kind: 'mock',
    async provision({ logicalNodeId, profile = 'development' } = {}) {
      if (logicalNodeId !== NODE01_ID) throw new Error('logical-node-id-must-be-NODE01');
      return {
        provider: 'mock',
        resourceId: 'mock-execution-resource-001',
        locator: 'mock://execution-environment/001',
        logicalNodeId,
        profile,
        state: 'simulated',
        verified: false,
        verifiedAt: null,
      };
    },
    async inspect(resourceId) {
      return { provider: 'mock', resourceId, state: 'simulated', reachable: false, verified: false };
    },
  };
}

export async function provisionRuntimeBinding({
  registry,
  providerName,
  profile = 'production',
  ownerApproved = false,
} = {}) {
  if (!registry || typeof registry.get !== 'function') throw new Error('runtime-provider-registry-required');
  const provider = registry.get(providerName);
  if (!provider) throw new Error('runtime-provider-not-configured');
  if (provider.kind !== 'mock' && ownerApproved !== true) throw new Error('owner-approval-required-for-real-provisioning');

  const resource = await provider.provision({ logicalNodeId: NODE01_ID, profile });
  const binding = {
    contract: RUNTIME_BINDING_CONTRACT,
    logicalNodeId: NODE01_ID,
    identityType: 'software-runtime',
    runtimeHostIsSeparate: true,
    provider: resource.provider || providerName,
    resourceId: resource.resourceId,
    locator: resource.locator,
    region: resource.region || null,
    profile,
    verified: resource.verified === true,
    verifiedAt: resource.verifiedAt || null,
    resourceState: resource.state || 'unknown',
  };
  return { binding, eligible: validateRuntimeBinding(binding).length === 0, validationErrors: validateRuntimeBinding(binding) };
}

export async function inspectRuntimeBinding({ registry, binding } = {}) {
  const errors = validateRuntimeBinding(binding);
  if (!registry || typeof registry.get !== 'function') return { status: 'blocked', errors: [...errors, 'runtime-provider-registry-required'] };
  const provider = registry.get(binding?.provider);
  if (!provider) return { status: 'blocked', errors: [...errors, 'runtime-provider-not-configured'] };
  const observation = await provider.inspect(binding.resourceId);
  const verified = observation?.verified === true && observation?.reachable === true;
  const nextBinding = {
    ...binding,
    verified,
    verifiedAt: verified ? new Date().toISOString() : null,
    resourceState: observation?.state || 'unknown',
  };
  const nextErrors = validateRuntimeBinding(nextBinding);
  return { status: nextErrors.length ? 'blocked' : 'eligible', binding: nextBinding, observation, errors: nextErrors };
}
