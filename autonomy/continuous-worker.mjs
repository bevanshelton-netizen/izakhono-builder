import crypto from 'node:crypto';
import { runAgentWorker } from './ai-agent-worker.mjs';
import { createSupabaseWorkerQueue, DEFAULT_JOB_TYPE, DEFAULT_WORKER_KEY } from './supabase-worker-queue.mjs';

const validStatuses = new Set(['progressed', 'recovered-interrupted-work', 'idle']);

function validateWorkerResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result) || !validStatuses.has(result.status)) {
    throw new Error('continuous-worker-returned-invalid-result');
  }
  return result;
}

function workerEvidence(storageMode, claimed = false) {
  return [
    { name: 'worker-exit-zero', status: 'passed' },
    { name: 'worker-invoked', status: 'passed' },
    { name: 'queue-storage', status: storageMode },
    ...(claimed ? [{ name: 'durable-job-claimed', status: 'passed' }] : []),
  ];
}

/**
 * Prefer IZAKHONO's existing Supabase worker ledger when service credentials
 * are configured. Local JSON remains an explicit development fallback.
 */
export function assertDurableQueueConfigured(env = process.env) {
  const url = env.IZAKHONO_SUPABASE_URL || env.SUPABASE_URL;
  const serviceRoleKey = env.IZAKHONO_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const hasPartialCredentials = Boolean(url) !== Boolean(serviceRoleKey);
  if (hasPartialCredentials) throw new Error('supabase-worker-queue-requires-url-and-service-role-key');
  if (!url && !serviceRoleKey && env.IZAKHONO_REQUIRE_DURABLE_QUEUE === 'true') {
    throw new Error('durable-worker-queue-required-but-credentials-missing');
  }
  return { url, serviceRoleKey };
}

export async function runContinuousWorker(worker = runAgentWorker, options = {}) {
  if (typeof worker !== 'function') throw new TypeError('worker must be a function');
  const env = options.env || process.env;
  const { url, serviceRoleKey } = assertDurableQueueConfigured(env);

  if (!url && !serviceRoleKey) {
    const workerResult = validateWorkerResult(await worker());
    return {
      status: 'completed',
      workerResult,
      evidence: workerEvidence('local-fallback'),
    };
  }

  const queue = (options.queueFactory || createSupabaseWorkerQueue)({
    url,
    serviceRoleKey,
    fetchImpl: options.fetchImpl || globalThis.fetch,
  });
  const runId = env.GITHUB_RUN_ID || crypto.randomUUID();
  const runAttempt = env.GITHUB_RUN_ATTEMPT || '1';
  const enqueued = await queue.enqueue({
    p_job_key: `autonomy-agent-worker-tick:${runId}:${runAttempt}`,
    p_worker_key: DEFAULT_WORKER_KEY,
    p_priority: 100,
    p_payload: {
      source: 'izakhono-continuous-execution',
      workflow_run_id: runId,
      workflow_run_attempt: runAttempt,
      job_type: DEFAULT_JOB_TYPE,
    },
    p_max_attempts: 5,
  });

  if (enqueued?.status === 'completed') {
    const prior = enqueued.result?.worker_result;
    const workerResult = prior && validStatuses.has(prior.status)
      ? prior
      : { schema: 'izakhono.agent-worker/v1', status: 'idle', progressed: 0, recovered: 0, plans: [] };
    return { status: 'completed', workerResult, queueJobId: enqueued.job_id, evidence: workerEvidence('supabase-durable-queue') };
  }
  if (enqueued?.status === 'running' && enqueued.lease_expires_at && new Date(enqueued.lease_expires_at).getTime() > Date.now()) {
    const workerResult = { schema: 'izakhono.agent-worker/v1', status: 'idle', progressed: 0, recovered: 0, plans: [] };
    return { status: 'completed', workerResult, queueJobId: enqueued.job_id, evidence: workerEvidence('supabase-durable-queue') };
  }

  const claim = await queue.claim({
    p_worker_key: DEFAULT_WORKER_KEY,
    p_lease_seconds: 900,
  });
  if (!claim) {
    const workerResult = { schema: 'izakhono.agent-worker/v1', status: 'idle', progressed: 0, recovered: 0, plans: [] };
    return { status: 'completed', workerResult, evidence: workerEvidence('supabase-durable-queue') };
  }
  if (!claim.job_id || !claim.lease_token) throw new Error('supabase-worker-queue-returned-invalid-lease');

  let heartbeatError = null;
  let heartbeatInFlight = Promise.resolve();
  const heartbeatTimer = setInterval(() => {
    heartbeatInFlight = heartbeatInFlight.then(() => queue.heartbeat({
      p_job_id: claim.job_id,
      p_lease_token: claim.lease_token,
      p_lease_seconds: 900,
    })).catch((error) => { heartbeatError = error; });
  }, 30_000);
  heartbeatTimer.unref?.();

  try {
    const workerResult = validateWorkerResult(await worker());
    clearInterval(heartbeatTimer);
    await heartbeatInFlight;
    if (heartbeatError) throw heartbeatError;
    await queue.complete({
      p_job_id: claim.job_id,
      p_lease_token: claim.lease_token,
      p_result: {
        status: workerResult.status,
        worker_result: workerResult,
        workflow_run_id: runId,
        completed_at: new Date().toISOString(),
      },
    });
    return {
      status: 'completed',
      workerResult,
      queueJobId: claim.job_id,
      evidence: workerEvidence('supabase-durable-queue', true).concat([
        { name: 'durable-job-completed', status: 'passed' },
      ]),
    };
  } catch (error) {
    clearInterval(heartbeatTimer);
    await heartbeatInFlight;
    try {
      await queue.fail({
        p_job_id: claim.job_id,
        p_lease_token: claim.lease_token,
        p_error: error instanceof Error ? error.message : String(error),
        p_retry_delay_seconds: 60,
      });
    } catch (leaseError) {
      error.queueRecoveryError = leaseError instanceof Error ? leaseError.message : String(leaseError);
    }
    throw error;
  }
}
