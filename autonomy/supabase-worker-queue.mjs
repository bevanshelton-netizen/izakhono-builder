const DEFAULT_WORKER_KEY = 'command';
const DEFAULT_JOB_TYPE = 'autonomy-agent-worker-tick';

function unwrap(value) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function createSupabaseWorkerQueue({
  url,
  serviceRoleKey,
  fetchImpl = globalThis.fetch,
}) {
  if (!url || !serviceRoleKey) throw new Error('supabase-worker-queue-credentials-required');
  if (typeof fetchImpl !== 'function') throw new Error('fetch-implementation-required');
  const baseUrl = url.replace(/\\/+$/, '');

  async function rpc(name, args) {
    const response = await fetchImpl(`${baseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(args),
    });
    const body = await response.text();
    let parsed = null;
    if (body) {
      try { parsed = JSON.parse(body); } catch { parsed = { message: body }; }
    }
    if (!response.ok) {
      const error = new Error(parsed?.message || parsed?.hint || `supabase-rpc-http-${response.status}`);
      error.status = response.status;
      error.code = parsed?.code;
      throw error;
    }
    return unwrap(parsed);
  }

  return {
    enqueue: (args) => rpc('iz_enqueue_autonomy_worker_job', args),
    claim: (args) => rpc('iz_claim_autonomy_worker_job', args),
    complete: (args) => rpc('iz_complete_autonomy_worker_job', args),
    heartbeat: (args) => rpc('iz_heartbeat_autonomy_worker_job', args),
    fail: (args) => rpc('iz_fail_autonomy_worker_job', args),
  };
}

export { DEFAULT_JOB_TYPE, DEFAULT_WORKER_KEY };
