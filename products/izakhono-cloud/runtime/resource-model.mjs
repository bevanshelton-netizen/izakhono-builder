import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

export const CLOUD_API_VERSION = '2026-12-01';
export const RESOURCE_TYPES = Object.freeze(['compute.instance', 'network.private', 'network.public-ip', 'storage.volume', 'storage.snapshot', 'storage.object-bucket']);
export const INSTANCE_STATES = Object.freeze(['planned', 'queued', 'provisioning', 'running', 'stopped', 'deleting', 'deleted', 'failed', 'unknown']);

const slug = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const safeLabel = /^[a-zA-Z0-9][a-zA-Z0-9 ._:/-]{0,127}$/;
const VOLUME_CLASSES = new Set(['standard','ssd','fast']);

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


export function normalizePrivateNetworkSpec(input = {}) {
  const name = String(input.name ?? '').trim();
  const region = String(input.region ?? '').trim().toLowerCase();
  const zone = String(input.zone ?? '').trim().toLowerCase();
  const cidr = String(input.cidr_ipv4 ?? '').trim();
  const [address, prefixText, extra] = cidr.split('/');
  const prefix = Number(prefixText);
  const errors = [];
  if (!name || !safeLabel.test(name)) errors.push('name must be 1-128 safe characters');
  if (!slug.test(region)) errors.push('region must be a valid region slug');
  if (!slug.test(zone)) errors.push('zone must be a valid zone slug');
  if (extra !== undefined || isIP(address) !== 4 || !Number.isInteger(prefix) || prefix < 8 || prefix > 30) errors.push('cidr_ipv4 must be a valid IPv4 CIDR from /8 to /30');
  if (input.cidr_ipv6 && (typeof input.cidr_ipv6 !== 'string' || !input.cidr_ipv6.includes('/') || isIP(input.cidr_ipv6.split('/')[0]) !== 6)) errors.push('cidr_ipv6 must be a valid IPv6 CIDR');
  const mtu = input.mtu === undefined ? 1500 : Number(input.mtu);
  if (!Number.isInteger(mtu) || mtu < 576 || mtu > 9000) errors.push('mtu must be an integer from 576 to 9000');
  if (errors.length) {
    const error = new Error('INVALID_NETWORK_SPEC');
    error.code = 'INVALID_NETWORK_SPEC';
    error.details = errors;
    throw error;
  }
  return Object.freeze({ name, region, zone, cidr_ipv4: cidr, cidr_ipv6: input.cidr_ipv6 || null, mtu, isolation: 'tenant' });
}

export function createPrivateNetworkIntent({ tenantId, projectId, spec, requestId = cloudId('req') }) {
  if (!tenantId || !projectId) throw new Error('TENANT_AND_PROJECT_REQUIRED');
  const normalized = normalizePrivateNetworkSpec(spec);
  const body = {
    api_version: CLOUD_API_VERSION, id: cloudId('net'), type: 'network.private',
    tenant_id: String(tenantId), project_id: String(projectId),
    region: normalized.region, zone: normalized.zone, name: normalized.name,
    spec: normalized, state: 'planned', public_live: false, request_id: String(requestId)
  };
  return Object.freeze({ ...body, intent_hash: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
}

export function normalizeVolumeSpec(input = {}) {
  const name = String(input.name ?? '').trim();
  const region = String(input.region ?? '').trim().toLowerCase();
  const zone = String(input.zone ?? '').trim().toLowerCase();
  const sizeGiB = Number(input.size_gib);
  const volumeClass = String(input.volume_class || 'standard');
  const errors = [];
  if (!name || !safeLabel.test(name)) errors.push('name must be 1-128 safe characters');
  if (!slug.test(region)) errors.push('region must be a valid region slug');
  if (!slug.test(zone)) errors.push('zone must be a valid zone slug');
  if (!Number.isInteger(sizeGiB) || sizeGiB < 1 || sizeGiB > 65536) errors.push('size_gib must be an integer from 1 to 65536');
  if (!VOLUME_CLASSES.has(volumeClass)) errors.push('volume_class must be standard, ssd or fast');
  if (errors.length) {
    const error = new Error('INVALID_VOLUME_SPEC');
    error.code = 'INVALID_VOLUME_SPEC';
    error.details = errors;
    throw error;
  }
  return Object.freeze({ name, region, zone, size_gib: sizeGiB, volume_class: volumeClass, encrypted: input.encrypted !== false, multi_attach: input.multi_attach === true });
}

export function createVolumeIntent({ tenantId, projectId, spec, requestId = cloudId('req') }) {
  if (!tenantId || !projectId) throw new Error('TENANT_AND_PROJECT_REQUIRED');
  const normalized = normalizeVolumeSpec(spec);
  const body = {
    api_version: CLOUD_API_VERSION, id: cloudId('vol'), type: 'storage.volume',
    tenant_id: String(tenantId), project_id: String(projectId),
    region: normalized.region, zone: normalized.zone, name: normalized.name,
    spec: normalized, state: 'planned', public_live: false, request_id: String(requestId)
  };
  return Object.freeze({ ...body, intent_hash: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
}


function ipv4Number(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) throw new Error('INVALID_IPV4_ADDRESS');
  return parts.reduce((value, part) => ((value << 8) | part) >>> 0, 0);
}
function cidrRange(cidr) {
  const [address, prefixText] = cidr.split('/');
  const prefix = Number(prefixText);
  const base = ipv4Number(address);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (base & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return [network, broadcast];
}
function cidrsOverlap(left, right) {
  const [aStart, aEnd] = cidrRange(left);
  const [bStart, bEnd] = cidrRange(right);
  return aStart <= bEnd && bStart <= aEnd;
}

export function planPrivateNetwork(intent, inventory = {}) {
  if (!intent || intent.type !== 'network.private' || intent.state !== 'planned') throw new Error('PLANNED_NETWORK_INTENT_REQUIRED');
  const key = `${intent.region}/${intent.zone}`;
  const capacity = inventory.zones?.[key];
  if (!capacity || capacity.verified !== true || capacity.health_status !== 'healthy') return Object.freeze({ accepted: false, status: 'capacity_unverified', resource_id: intent.id, mutation_performed: false });
  const cidrs = Array.isArray(capacity.allocated_cidrs) ? capacity.allocated_cidrs : [];
  if (cidrs.some(cidr => {
    try { return cidrsOverlap(intent.spec.cidr_ipv4, cidr); } catch { return true; }
  })) return Object.freeze({ accepted: false, status: 'cidr_overlap', resource_id: intent.id, mutation_performed: false });
  const availableNetworks = Number(capacity.available_networks);
  if (!Number.isFinite(availableNetworks) || availableNetworks < 1) return Object.freeze({ accepted: false, status: 'insufficient_capacity', resource_id: intent.id, mutation_performed: false });
  return Object.freeze({ accepted: true, status: 'plan_ready', resource_id: intent.id, requires_owner_approval: true, mutation_performed: false });
}

export function planVolume(intent, inventory = {}) {
  if (!intent || intent.type !== 'storage.volume' || intent.state !== 'planned') throw new Error('PLANNED_VOLUME_INTENT_REQUIRED');
  const key = `${intent.region}/${intent.zone}`;
  const capacity = inventory.zones?.[key];
  if (!capacity || capacity.verified !== true || capacity.health_status !== 'healthy') return Object.freeze({ accepted: false, status: 'capacity_unverified', resource_id: intent.id, mutation_performed: false });
  const availableStorage = Number(capacity.available_storage_gib);
  if (!Number.isFinite(availableStorage) || availableStorage < intent.spec.size_gib) return Object.freeze({ accepted: false, status: 'insufficient_capacity', resource_id: intent.id, mutation_performed: false });
  return Object.freeze({ accepted: true, status: 'plan_ready', resource_id: intent.id, provider: capacity.provider || null, requires_owner_approval: true, mutation_performed: false });
}

export function planInstance(intent, catalog = {}) {
  if (!intent || intent.type !== 'compute.instance' || intent.state !== 'planned') throw new Error('PLANNED_INSTANCE_INTENT_REQUIRED');
  const key = `${intent.region}/${intent.zone}`;
  const capacity = catalog.zones?.[key];
  if (!capacity || capacity.verified !== true || capacity.health_status !== 'healthy') return Object.freeze({ accepted: false, status: 'capacity_unverified', resource_id: intent.id, reason: 'No verified healthy capacity inventory exists for the requested zone.' });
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
