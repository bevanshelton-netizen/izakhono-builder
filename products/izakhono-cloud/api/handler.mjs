import { createResourceIntent, createPrivateNetworkIntent, createVolumeIntent, planInstance, planPrivateNetwork, planVolume } from '../runtime/resource-model.mjs';
import { submitInstanceJob } from '../runtime/job-engine.mjs';

const MAX_BODY_BYTES = 64 * 1024;
const READ_ROLES = new Set(['cloud:read', 'cloud:write', 'cloud:admin']);
const WRITE_ROLES = new Set(['cloud:write', 'cloud:admin']);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
function safeError(error) {
  const code = String(error?.code || error?.message || 'REQUEST_FAILED');
  const known = new Set([
    'INVALID_INSTANCE_SPEC','INVALID_NETWORK_SPEC','INVALID_VOLUME_SPEC',
    'TENANT_AND_PROJECT_REQUIRED','PLANNED_INSTANCE_INTENT_REQUIRED',
    'PLANNED_NETWORK_INTENT_REQUIRED','PLANNED_VOLUME_INTENT_REQUIRED',
    'VALID_IDEMPOTENCY_KEY_REQUIRED','IDEMPOTENCY_KEY_REQUEST_CONFLICT','INVALID_JSON','REQUEST_BODY_TOO_LARGE'
  ]);
  return known.has(code) ? code : 'REQUEST_FAILED';
}
async function readJson(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'), { status: 413 });
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'), { status: 413 });
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('INVALID_JSON'), { status: 400 }); }
}
function assertRole(principal, allowed) {
  const roles = Array.isArray(principal?.roles) ? principal.roles : [];
  if (!roles.some(role => allowed.has(role))) throw Object.assign(new Error('FORBIDDEN'), { status: 403 });
}
function assertProject(principal, projectId) {
  const projects = Array.isArray(principal?.projectIds) ? principal.projectIds.map(String) : [];
  if (!projectId || !projects.includes(String(projectId))) throw Object.assign(new Error('PROJECT_SCOPE_DENIED'), { status: 403 });
}
function publicJob(job) {
  return {
    id: job.id, project_id: job.project_id, resource_id: job.resource_id,
    operation: job.operation, status: job.status, attempts: job.attempts,
    error_code: job.error_code, created_at: job.created_at, updated_at: job.updated_at,
    version: job.version
  };
}
function publicPlan(plan) {
  const { provider_node, ...safe } = plan;
  return safe;
}

export function createCloudApiHandler({ authenticate, jobStore, inventoryProvider, audit = async () => {} } = {}) {
  if (typeof authenticate !== 'function') throw new Error('AUTHENTICATOR_REQUIRED');
  if (!jobStore || typeof jobStore.create !== 'function') throw new Error('CLOUD_JOB_STORE_REQUIRED');
  if (!inventoryProvider || typeof inventoryProvider.getSnapshot !== 'function') throw new Error('CAPACITY_INVENTORY_PROVIDER_REQUIRED');

  return async function handleCloudRequest(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (method === 'GET' && path === '/health') {
      return json({ service: 'izakhono-cloud-api', status: 'software-foundation', production_live: false, provisioning_enabled: false });
    }

    let principal;
    try {
      principal = await authenticate(request);
      if (!principal?.organizationId) throw new Error('AUTHENTICATION_REQUIRED');
    } catch {
      return json({ error: 'UNAUTHENTICATED' }, 401);
    }
    try { assertRole(principal, READ_ROLES); } catch { return json({ error: 'FORBIDDEN' }, 403); }

    if (method === 'GET' && path === '/v1/catalog') {
      return json({
        api_version: '2026-12-01',
        offerings: [
          { id: 'compute.instance', resource_type: 'compute.instance', status: 'planned' },
          { id: 'network.private', resource_type: 'network.private', status: 'planned' },
          { id: 'storage.volume', resource_type: 'storage.volume', status: 'planned' }
        ]
      });
    }

    if (method === 'GET' && path === '/v1/regions') {
      const regions = typeof inventoryProvider.listRegions === 'function'
        ? await inventoryProvider.listRegions({ organizationId: principal.organizationId })
        : [];
      return json({ api_version: '2026-12-01', regions });
    }

    const jobMatch = path.match(/^\/v1\/jobs\/([a-zA-Z0-9_-]{1,128})$/);
    if (method === 'GET' && jobMatch) {
      const job = await jobStore.get(jobMatch[1], principal.organizationId);
      if (!job) return json({ error: 'JOB_NOT_FOUND' }, 404);
      if (!Array.isArray(principal.projectIds) || !principal.projectIds.map(String).includes(String(job.project_id))) return json({ error: 'PROJECT_SCOPE_DENIED' }, 403);
      return json(publicJob(job));
    }

    if (method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    try {
      assertRole(principal, WRITE_ROLES);
      const body = await readJson(request);
      const projectId = String(body.project_id || '');
      assertProject(principal, projectId);
      const region = String(body.region || '').trim().toLowerCase();
      const zone = String(body.zone || '').trim().toLowerCase();
      const snapshot = await inventoryProvider.getSnapshot({ organizationId: principal.organizationId, projectId, region, zone });
      const inventory = snapshot?.zones ? snapshot : { zones: {} };

      if (path === '/v1/instances/plan') {
        const intent = createResourceIntent({ tenantId: principal.organizationId, projectId, spec: body });
        return json(publicPlan(planInstance(intent, inventory)));
      }
      if (path === '/v1/networks/plan') {
        const intent = createPrivateNetworkIntent({ tenantId: principal.organizationId, projectId, spec: body });
        return json(publicPlan(planPrivateNetwork(intent, inventory)));
      }
      if (path === '/v1/volumes/plan') {
        const intent = createVolumeIntent({ tenantId: principal.organizationId, projectId, spec: body });
        return json(publicPlan(planVolume(intent, inventory)));
      }
      if (path === '/v1/instances') {
        const idempotencyKey = request.headers.get('idempotency-key') || '';
        const intent = createResourceIntent({ tenantId: principal.organizationId, projectId, spec: body });
        const result = await submitInstanceJob({ store: jobStore, intent, inventory, idempotencyKey });
        if (!result.accepted) return json({ error: result.status.toUpperCase(), mutation_performed: false }, 409);
        await audit({ organizationId: principal.organizationId, actorId: principal.subject || null, action: 'cloud.instance.submit', targetId: result.job.id, outcome: 'queued' });
        return json({ job: publicJob(result.job), created: result.created, provisioning_started: false }, 202);
      }
      return json({ error: 'NOT_FOUND' }, 404);
    } catch (error) {
      return json({ error: safeError(error) }, error?.status || (safeError(error).startsWith('INVALID_') ? 400 : 400));
    }
  };
}
