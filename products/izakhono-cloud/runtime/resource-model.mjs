import { createHash, randomUUID } from 'node:crypto';

export const CLOUD_API_VERSION = '2026-12-01';
export const RESOURCE_TYPES = Object.freeze(['compute.instance', 'network.private', 'network.public-ip', 'storage.volume', 'storage.snapshot', 'storage.object-bucket']);
export const INSTANCE_STATES = Object.freeze(['planned', 'queued', 'provisioning', 'running', 'stopped', 'deleting', 'deleted', 'failed', 'unknown']);

const slug = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const safeLabel = /^[a-zA-Z0-9][a-zA-Z0-9 ._:/-]{0,127}$/;

export function cloudId(prefix = 'res') {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

export function normalizeInstanceSpec(input = {}) {
  const name = String(input.name ?? '').trim();
  const image = String(input.image ?? '').trim();
  const region = String(input.region ?? '').trim().toLowerCase();
  const zone = String(input.zone ?? '').trim().toLowerCase();
  const vcpu = Number(input.vcpu);
  const memoryMiB = Number(input.memory_mib);
  const diskGiB = Number(input.disk_gib);
  const errors = [];

  if (!name || !safeLabel.test(name)) errors.push('name must be 1-128 safe characters');
  if (!image || !safeLabel.test(image)) errors.push('image must be a catalog image identifier');
  if (!slug.test(region)) errors.push('region must be a valid region slug');
  if (!slug.test(zone)) errors.push('zone must be a valid zone slug');
  if (!Number.isInteger(vcpu) || vcpu < 1 || vcpu > 128) errors.push('vcpu must be an integer from 1 to 128');
  if (!Number.isInteger(memoryMiB) || memoryMiB < 512 || memoryMiB > 1048576) errors.push('memory_mib must be an integer from 512 to 1048576');
  if (!Number.isInteger(diskGiB) || diskGiB < 8 || diskGiB > 65536) errors.push('disk_gib must be an integer from 8 to 65536');

  if (errors.length) {
    const error = new Error('INVALID_INSTANCE_SPEC');
    error.code = 'INVALID_INSTANCE_SPEC';
    error.details = errors;
    throw error;
  }

  return Object.freeze({ name, image, region, zone, vcpu, memory_mib: memoryMiB, disk_gib: diskGiB });
}

export function createResourceIntent({ tenantId, projectId, logicalNodeId = 'NODE01', spec, requestId = cloudId('req') }) {
  if (!tenantId || !projectId) throw new Error('TENANT_AND_PROJECT_REQUIRED');
  if (logicalNodeId !== 'NODE01' && !/^NODE[0-9]{2,}$/.test(logicalNodeId)) throw new Error('INVALID_LOGICAL_NODE_ID');
  const normalized = normalizeInstanceSpec(spec);
  const id = cloudId('res');
  const createdAt = new Date().toISOString();
  const body = {
    api_version: CLOUD_API_VERSION,
    id,
    type: 'compute.instance',
    tenant_id: String(tenantId),
    project_id: String(projectId),
    logical_node_id: logicalNodeId,
    identity_type: 'software-runtime',
    runtime_host: null,
    runtime_host_is_separate: true,
    provider: null,
    provider_resource_id: null,
    region: normalized.region,
    zone: normalized.zone,
    name: normalized.name,
    spec: normalized,
    state: 'planned',
    public_live: false,
    created_at: createdAt,
    request_id: String(requestId)
  };
  return Object.freeze({ ...body, intent_hash: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
}

export function planInstance(intent, catalog = {}) {
  if (!intent || intent.type !== 'compute.instance' || intent.state !== 'planned') throw new Error('PLANNED_INSTANCE_INTENT_REQUIRED');
  const key = `${intent.region}/${intent.zone}`;
  const capacity = catalog.zones?.[key];
  if (!capacity) return Object.freeze({ accepted: false, status: 'capacity_unverified', resource_id: intent.id, reason: 'No verified capacity inventory exists for the requested zone.' });
  const available = capacity.available || {};
  const enough = Number(available.vcpu) >= intent.spec.vcpu
    && Number(available.memory_mib) >= intent.spec.memory_mib
    && Number(available.disk_gib) >= intent.spec.disk_gib;
  if (!enough) return Object.freeze({ accepted: false, status: 'insufficient_capacity', resource_id: intent.id, reason: 'Requested resources exceed verified available capacity.' });
  return Object.freeze({
    accepted: true,
    status: 'plan_ready',
    resource_id: intent.id,
    provider: capacity.provider || null,
    provider_node: capacity.provider_node || null,
    reservation: { vcpu: intent.spec.vcpu, memory_mib: intent.spec.memory_mib, disk_gib: intent.spec.disk_gib },
    requires_owner_approval: true,
    mutation_performed: false
  });
}

export function assertMutationApproval({ enabled, configuredToken, suppliedToken, idempotencyKey, allowedTarget, target }) {
  if (enabled !== true) throw new Error('CLOUD_MUTATIONS_DISABLED');
  if (!configuredToken || !suppliedToken || configuredToken !== suppliedToken) throw new Error('OWNER_APPROVAL_REQUIRED');
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 12 || idempotencyKey.length > 200) throw new Error('VALID_IDEMPOTENCY_KEY_REQUIRED');
  if (!allowedTarget || !target || !allowedTarget.includes(target)) throw new Error('TARGET_NOT_ALLOWLISTED');
  return true;
}
