import assert from 'node:assert/strict';
import { createSupabaseWorkerQueue } from './supabase-worker-queue.mjs';

const calls = [];
const fetchImpl = async (url, init) => {
  calls.push({ url, init });
  const name = url.split('/').pop();
  const body = {
    iz_enqueue_autonomy_worker_job: { job_id: 'job-1', status: 'queued' },
    iz_claim_autonomy_worker_job: { job_id: 'job-1', lease_token: 'lease-1', attempts: 1 },
    iz_complete_autonomy_worker_job: { job_id: 'job-1', status: 'completed' },
    iz_heartbeat_autonomy_worker_job: { job_id: 'job-1', lease_expires_at: '2030-01-01T00:00:00Z' },
    iz_fail_autonomy_worker_job: { job_id: 'job-1', status: 'queued' },
  }[name];
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const queue = createSupabaseWorkerQueue({
  url: 'https://example.supabase.co/',
  serviceRoleKey: 'test-service-role-key',
  fetchImpl,
});
assert.deepEqual(await queue.enqueue({ p_job_key: 'tick-1' }), { job_id: 'job-1', status: 'queued' });
assert.deepEqual(await queue.claim({ p_worker_key: 'command' }), { job_id: 'job-1', lease_token: 'lease-1', attempts: 1 });
assert.deepEqual(await queue.heartbeat({ p_job_id: 'job-1', p_lease_token: 'lease-1' }), { job_id: 'job-1', lease_expires_at: '2030-01-01T00:00:00Z' });
assert.deepEqual(await queue.complete({ p_job_id: 'job-1', p_lease_token: 'lease-1' }), { job_id: 'job-1', status: 'completed' });
assert.equal(calls.length, 4);
assert.equal(calls[0].url, 'https://example.supabase.co/rest/v1/rpc/iz_enqueue_autonomy_worker_job');
assert.equal(calls[0].init.headers.apikey, 'test-service-role-key');
assert.equal(calls[0].init.headers.Authorization, 'Bearer test-service-role-key');
await assert.rejects(
  () => createSupabaseWorkerQueue({ url: 'https://example.supabase.co', serviceRoleKey: 'key', fetchImpl: async () => new Response('denied', { status: 403 }) }).claim({}),
  /denied/,
);
console.log('[PASS] Supabase worker queue client authenticates, calls the RPC contract, and surfaces errors.');
