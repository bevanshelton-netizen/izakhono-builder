import { createHash, randomUUID } from 'node:crypto';

const TRANSITIONS = Object.freeze({
  queued: new Set(['running', 'failed', 'cancelled']),
  running: new Set(['waiting_provider', 'configuring', 'succeeded', 'failed', 'cancelled']),
  waiting_provider: new Set(['configuring', 'failed', 'cancelled']),
  configuring: new Set(['succeeded', 'failed', 'cancelled']),
  succeeded: new Set(), failed: new Set(), cancelled: new Set()
});
const PATCH_KEYS = new Set(['provider_task_ref', 'provider_resource_id', 'result', 'error_code', 'attempts']);

function requestHash(request) {
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}
function mapJob(row) {
  if (!row) return null;
  return {
    id: row.id, organization_id: row.organization_id, project_id: row.project_id,
    resource_id: row.resource_id, operation: row.operation, idempotency_key: row.idempotency_key,
    request_hash: row.request_hash, status: row.status, attempts: Number(row.attempts),
    provider_task_ref: row.provider_task_ref || null, provider_resource_id: row.provider_resource_id || null,
    result: row.result_json || null, error_code: row.error_code || null,
    created_at: row.created_at, updated_at: row.updated_at, version: Number(row.version)
  };
}
async function inTenant(pool, organizationId, work) {
  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  const release = typeof client.release === 'function' ? () => client.release() : () => {};
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [String(organizationId)]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    release();
  }
}

/**
 * PostgreSQL-backed job store. Use a dedicated least-privilege app role with
 * RLS enabled; never connect as a superuser or table owner in production.
 */
export function createPostgresCloudJobStore(pool) {
  if (!pool || typeof pool.query !== 'function') throw new Error('POSTGRES_POOL_REQUIRED');
  return Object.freeze({
    persistence: 'postgresql',
    async create({ organizationId, projectId, resourceId, operation, idempotencyKey, request }) {
      if (!organizationId || !projectId || !resourceId || !operation) throw new Error('JOB_SCOPE_REQUIRED');
      if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 12 || idempotencyKey.length > 200) throw new Error('VALID_IDEMPOTENCY_KEY_REQUIRED');
      const hash = requestHash(request);
      return inTenant(pool, organizationId, async client => {
        const id = `job_${randomUUID().replaceAll('-', '')}`;
        const inserted = await client.query(
          `INSERT INTO cloud_jobs (id, organization_id, project_id, resource_id, operation, idempotency_key, request_hash, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'queued')
           ON CONFLICT (organization_id, idempotency_key) DO NOTHING
           RETURNING *`,
          [id, String(organizationId), String(projectId), String(resourceId), String(operation), idempotencyKey, hash]
        );
        if (inserted.rows.length) {
          await client.query(
            `INSERT INTO cloud_job_events (organization_id, job_id, from_state, to_state, event_json)
             VALUES ($1,$2,NULL,'queued',$3::jsonb)`,
            [String(organizationId), id, JSON.stringify({ operation })]
          );
          return { created: true, job: mapJob(inserted.rows[0]) };
        }
        const prior = await client.query(
          'SELECT * FROM cloud_jobs WHERE organization_id=$1 AND idempotency_key=$2',
          [String(organizationId), idempotencyKey]
        );
        if (!prior.rows.length) throw new Error('IDEMPOTENCY_RECORD_NOT_FOUND');
        if (prior.rows[0].request_hash !== hash) throw new Error('IDEMPOTENCY_KEY_REQUEST_CONFLICT');
        return { created: false, job: mapJob(prior.rows[0]) };
      });
    },
    async get(jobId, organizationId) {
      return inTenant(pool, organizationId, async client => {
        const result = await client.query('SELECT * FROM cloud_jobs WHERE id=$1 AND organization_id=$2', [jobId, String(organizationId)]);
        return mapJob(result.rows[0]);
      });
    },
    async transition(jobId, organizationId, expectedVersion, nextState, patch = {}) {
      for (const key of Object.keys(patch)) if (!PATCH_KEYS.has(key)) throw new Error('JOB_PATCH_FIELD_NOT_ALLOWED');
      return inTenant(pool, organizationId, async client => {
        const selected = await client.query('SELECT * FROM cloud_jobs WHERE id=$1 AND organization_id=$2 FOR UPDATE', [jobId, String(organizationId)]);
        const current = selected.rows[0];
        if (!current) throw new Error('JOB_NOT_FOUND');
        if (Number(current.version) !== Number(expectedVersion)) throw new Error('JOB_VERSION_CONFLICT');
        if (!TRANSITIONS[current.status]?.has(nextState)) throw new Error('INVALID_JOB_TRANSITION');
        const result = await client.query(
          `UPDATE cloud_jobs SET
             status=$4,
             provider_task_ref=CASE WHEN $5 THEN $6 ELSE provider_task_ref END,
             provider_resource_id=CASE WHEN $7 THEN $8 ELSE provider_resource_id END,
             result_json=CASE WHEN $9 THEN $10::jsonb ELSE result_json END,
             error_code=CASE WHEN $11 THEN $12 ELSE error_code END,
             attempts=CASE WHEN $13 THEN $14 ELSE attempts END,
             version=version+1, updated_at=now()
           WHERE id=$1 AND organization_id=$2 AND version=$3
           RETURNING *`,
          [jobId, String(organizationId), Number(expectedVersion), nextState,
            Object.hasOwn(patch, 'provider_task_ref'), patch.provider_task_ref ?? null,
            Object.hasOwn(patch, 'provider_resource_id'), patch.provider_resource_id ?? null,
            Object.hasOwn(patch, 'result'), patch.result === undefined ? null : JSON.stringify(patch.result),
            Object.hasOwn(patch, 'error_code'), patch.error_code ?? null,
            Object.hasOwn(patch, 'attempts'), patch.attempts ?? null]
        );
        if (!result.rows.length) throw new Error('JOB_VERSION_CONFLICT');
        await client.query(
          `INSERT INTO cloud_job_events (organization_id, job_id, from_state, to_state, event_json)
           VALUES ($1,$2,$3,$4,$5::jsonb)`,
          [String(organizationId), jobId, current.status, nextState, JSON.stringify({ patch_keys: Object.keys(patch) })]
        );
        return mapJob(result.rows[0]);
      });
    },
    async listEvents(jobId, organizationId) {
      return inTenant(pool, organizationId, async client => {
        const result = await client.query(
          'SELECT job_id, organization_id, from_state, to_state, event_json, occurred_at FROM cloud_job_events WHERE job_id=$1 AND organization_id=$2 ORDER BY id',
          [jobId, String(organizationId)]
        );
        return result.rows.map(row => ({ job_id: row.job_id, organization_id: row.organization_id, from: row.from_state, to: row.to_state, detail: row.event_json, at: row.occurred_at }));
      });
    }
  });
}
