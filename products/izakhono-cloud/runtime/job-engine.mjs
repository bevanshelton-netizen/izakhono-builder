import { createHash, randomUUID } from 'node:crypto';

const JOB_STATES = new Set(['queued', 'running', 'waiting_provider', 'configuring', 'succeeded', 'failed', 'cancelled']);
const TRANSITIONS = Object.freeze({
  queued: new Set(['running', 'failed', 'cancelled']),
  running: new Set(['waiting_provider', 'configuring', 'succeeded', 'failed', 'cancelled']),
  waiting_provider: new Set(['configuring', 'failed', 'cancelled']),
  configuring: new Set(['succeeded', 'failed', 'cancelled']),
  succeeded: new Set(),
  failed: new Set(),
  cancelled: new Set()
});

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function safeCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * In-memory job store for unit tests and local development only.
 * Production must use the PostgreSQL job/idempotency tables and transactional
 * compare-and-set updates; this implementation intentionally advertises that.
 */
export function createMemoryCloudJobStore() {
  const jobs = new Map();
  const idempotency = new Map();
  const events = [];

  return Object.freeze({
    persistence: 'memory-test-development-only',
    create({ organizationId, projectId, resourceId, operation, idempotencyKey, request }) {
      if (!organizationId || !projectId || !resourceId || !operation) throw new Error('JOB_SCOPE_REQUIRED');
      if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 12 || idempotencyKey.length > 200) throw new Error('VALID_IDEMPOTENCY_KEY_REQUIRED');
      const requestHash = hash(request);
      const indexKey = `${organizationId}:${idempotencyKey}`;
      const priorId = idempotency.get(indexKey);
      if (priorId) {
        const prior = jobs.get(priorId);
        if (prior.request_hash !== requestHash) throw new Error('IDEMPOTENCY_KEY_REQUEST_CONFLICT');
        return { created: false, job: safeCopy(prior) };
      }
      const now = new Date().toISOString();
      const job = {
        id: `job_${randomUUID().replaceAll('-', '')}`,
        organization_id: String(organizationId),
        project_id: String(projectId),
        resource_id: String(resourceId),
        operation: String(operation),
        idempotency_key: idempotencyKey,
        request_hash: requestHash,
        status: 'queued',
        attempts: 0,
        provider_task_ref: null,
        provider_resource_id: null,
        result: null,
        error_code: null,
        created_at: now,
        updated_at: now,
        version: 1
      };
      jobs.set(job.id, job);
      idempotency.set(indexKey, job.id);
      events.push({ job_id: job.id, organization_id: job.organization_id, from: null, to: 'queued', at: now });
      return { created: true, job: safeCopy(job) };
    },
    get(jobId, organizationId) {
      const job = jobs.get(jobId);
      if (!job || job.organization_id !== String(organizationId)) return null;
      return safeCopy(job);
    },
    transition(jobId, organizationId, expectedVersion, nextState, patch = {}) {
      if (!JOB_STATES.has(nextState)) throw new Error('INVALID_JOB_STATE');
      const job = jobs.get(jobId);
      if (!job || job.organization_id !== String(organizationId)) throw new Error('JOB_NOT_FOUND');
      if (job.version !== expectedVersion) throw new Error('JOB_VERSION_CONFLICT');
      if (!TRANSITIONS[job.status].has(nextState)) throw new Error('INVALID_JOB_TRANSITION');
      const allowedPatch = ['provider_task_ref', 'provider_resource_id', 'result', 'error_code', 'attempts'];
      for (const key of Object.keys(patch)) if (!allowedPatch.includes(key)) throw new Error('JOB_PATCH_FIELD_NOT_ALLOWED');
      const from = job.status;
      Object.assign(job, safeCopy(patch), { status: nextState, updated_at: new Date().toISOString(), version: job.version + 1 });
      events.push({ job_id: job.id, organization_id: job.organization_id, from, to: nextState, at: job.updated_at });
      return safeCopy(job);
    },
    listEvents(jobId, organizationId) {
      const job = jobs.get(jobId);
      if (!job || job.organization_id !== String(organizationId)) return [];
      return events.filter(event => event.job_id === jobId).map(safeCopy);
    }
  });
}

/** Validate and queue a non-mutating instance request using verified capacity. */
export async function submitInstanceJob({ store, intent, inventory, idempotencyKey }) {
  if (!store || typeof store.create !== 'function') throw new Error('CLOUD_JOB_STORE_REQUIRED');
  if (!intent || intent.type !== 'compute.instance' || intent.state !== 'planned') throw new Error('PLANNED_INSTANCE_INTENT_REQUIRED');
  const zoneKey = `${intent.region}/${intent.zone}`;
  const capacity = inventory?.zones?.[zoneKey];
  if (!capacity || capacity.verified !== true || capacity.health_status !== 'healthy') {
    return Object.freeze({ accepted: false, status: 'capacity_unverified', mutation_performed: false });
  }
  const available = capacity.available || {};
  const enough = Number(available.vcpu) >= intent.spec.vcpu
    && Number(available.memory_mib) >= intent.spec.memory_mib
    && Number(available.disk_gib) >= intent.spec.disk_gib;
  if (!enough) return Object.freeze({ accepted: false, status: 'insufficient_capacity', mutation_performed: false });

  const request = {
    type: intent.type, tenant_id: intent.tenant_id,
    project_id: intent.project_id, region: intent.region, zone: intent.zone, spec: intent.spec
  };
  const result = await store.create({
    organizationId: intent.tenant_id,
    projectId: intent.project_id,
    resourceId: intent.id,
    operation: 'compute.instance.create',
    idempotencyKey,
    request
  });
  return Object.freeze({
    accepted: true,
    status: result.job.status,
    created: result.created,
    job: result.job,
    provider: capacity.provider || null,
    provider_node: capacity.provider_node || null,
    mutation_performed: false
  });
}

/**
 * Provider execution is deliberately a separate owner-gated phase.
 * This function submits a clone only; it never marks the instance running.
 * The caller must supply an atomic capacity reservation and a verified template mapping.
 */
export async function beginInstanceProvisioning({
  store, jobId, organizationId, intent, inventory, provider, providerNode,
  templateVmid, vmid, approval, reserveCapacity, releaseCapacity
}) {
  const job = store.get(jobId, organizationId);
  if (!job) throw new Error('JOB_NOT_FOUND');
  if (job.status !== 'queued') throw new Error('JOB_NOT_QUEUED');
  if (!approval || approval.enabled !== true || approval.ownerApproved !== true) throw new Error('OWNER_APPROVAL_REQUIRED');
  if (typeof reserveCapacity !== 'function') throw new Error('ATOMIC_CAPACITY_RESERVATION_REQUIRED');
  if (typeof releaseCapacity !== 'function') throw new Error('CAPACITY_RELEASE_CALLBACK_REQUIRED');
  if (!provider || provider.provider !== 'proxmox-ve' || typeof provider.createInstance !== 'function') throw new Error('SUPPORTED_PROVIDER_ADAPTER_REQUIRED');

  const zoneKey = `${intent.region}/${intent.zone}`;
  const capacity = inventory?.zones?.[zoneKey];
  if (!capacity || capacity.verified !== true || capacity.provider_node !== providerNode || capacity.provider !== provider.provider) throw new Error('VERIFIED_PROVIDER_CAPACITY_REQUIRED');
  const lease = await reserveCapacity({ job, intent, capacity });
  if (!lease || lease.reserved !== true || !lease.reservation_id) throw new Error('CAPACITY_RESERVATION_DENIED');

  let running = store.transition(job.id, organizationId, job.version, 'running', { attempts: job.attempts + 1 });
  try {
    const task = await provider.createInstance({
      node: providerNode, templateVmid, vmid, spec: intent.spec,
      approvalToken: approval.providerApprovalToken,
      idempotencyKey: approval.providerIdempotencyKey
    });
    const taskRef = typeof task === 'string' ? task : task?.task;
    if (!taskRef) throw new Error('PROVIDER_TASK_REFERENCE_REQUIRED');
    return store.transition(job.id, organizationId, running.version, 'waiting_provider', {
      provider_task_ref: String(taskRef),
      provider_resource_id: String(vmid),
      result: { reservation_id: lease.reservation_id, provider: provider.provider, provider_node: providerNode, template_vmid: String(templateVmid) }
    });
  } catch (error) {
    // Provider submission outcome may be ambiguous (request accepted, response lost).
    // Keep capacity held until provider inventory reconciliation proves safe release.
    return store.transition(job.id, organizationId, running.version, 'failed', {
      error_code: String(error?.code || error?.message || 'PROVIDER_SUBMISSION_FAILED').slice(0, 120),
      result: { reservation_id: lease.reservation_id, capacity_retained_for_reconciliation: true }
    });
  }
}

/**
 * Reconcile one asynchronous provider task.
 * Clone completion is checked before configuration; configuration completion
 * is checked before success. This function never starts the VM.
 */
export async function advanceInstanceProvisioning({
  store, jobId, organizationId, provider, providerNode, vmid, intent,
  approval, releaseCapacity, commitCapacity
}) {
  const job = store.get(jobId, organizationId);
  if (!job) throw new Error('JOB_NOT_FOUND');
  if (!['waiting_provider', 'configuring'].includes(job.status)) throw new Error('JOB_NOT_AWAITING_PROVIDER');
  if (!provider || typeof provider.getTaskStatus !== 'function') throw new Error('PROVIDER_TASK_INSPECTION_REQUIRED');

  const task = await provider.getTaskStatus(providerNode, job.provider_task_ref);
  if (task?.status !== 'stopped') return Object.freeze({ ...job, provider_task_pending: true });

  if (task.exitstatus !== 'OK') {
    // Provider tasks can leave partial resources. Keep the lease until a provider-side
    // inventory check confirms cleanup; never overbook on assumption.
    return store.transition(job.id, organizationId, job.version, 'failed', {
      error_code: String(task.exitstatus || 'PROVIDER_TASK_FAILED').slice(0, 120),
      result: { ...(job.result || {}), provider_task_status: task.status, provider_exit_status: task.exitstatus || null, capacity_retained_for_reconciliation: true }
    });
  }

  if (job.status === 'waiting_provider') {
    if (!approval?.enabled || !approval?.ownerApproved) throw new Error('OWNER_APPROVAL_REQUIRED');
    if (typeof provider.configureInstance !== 'function') throw new Error('PROVIDER_CONFIGURE_CAPABILITY_REQUIRED');
    try {
      const configTask = await provider.configureInstance({
        node: providerNode, vmid, spec: intent.spec,
        approvalToken: approval.providerApprovalToken,
        idempotencyKey: approval.configureIdempotencyKey
      });
      const configTaskRef = typeof configTask === 'string' ? configTask : configTask?.task;
      if (!configTaskRef) throw new Error('PROVIDER_CONFIG_TASK_REFERENCE_REQUIRED');
      return store.transition(job.id, organizationId, job.version, 'configuring', {
        provider_task_ref: String(configTaskRef),
        result: { ...(job.result || {}), clone_completed: true, configuration_submitted: true }
      });
    } catch (error) {
      return store.transition(job.id, organizationId, job.version, 'failed', {
        error_code: String(error?.code || error?.message || 'PROVIDER_CONFIG_SUBMISSION_FAILED').slice(0, 120),
        result: { ...(job.result || {}), clone_completed: true, capacity_retained_for_reconciliation: true }
      });
    }
  }

  if (typeof commitCapacity !== 'function') throw new Error('CAPACITY_COMMIT_CALLBACK_REQUIRED');
  await commitCapacity({ job, intent, reservation_id: job.result?.reservation_id, provider_resource_id: job.provider_resource_id });
  return store.transition(job.id, organizationId, job.version, 'succeeded', {
    result: { ...(job.result || {}), configuration_completed: true, provider_task_status: task.status, provider_exit_status: task.exitstatus }
  });
}
