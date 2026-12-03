import assert from 'node:assert/strict';
import { assertDurableQueueConfigured, runContinuousWorker } from './continuous-worker.mjs';

assert.deepEqual(assertDurableQueueConfigured({}), { url: undefined, serviceRoleKey: undefined });
assert.throws(() => assertDurableQueueConfigured({ IZAKHONO_REQUIRE_DURABLE_QUEUE: 'true' }), /durable-worker-queue-required-but-credentials-missing/);
assert.throws(() => assertDurableQueueConfigured({ IZAKHONO_SUPABASE_URL: 'https://example.supabase.co' }), /requires-url-and-service-role-key/);
assert.deepEqual(assertDurableQueueConfigured({ IZAKHONO_SUPABASE_URL: 'https://example.supabase.co', IZAKHONO_SUPABASE_SERVICE_ROLE_KEY: 'secret', IZAKHONO_REQUIRE_DURABLE_QUEUE: 'true' }), { url: 'https://example.supabase.co', serviceRoleKey: 'secret' });

let localCalls = 0;
const localResult = await runContinuousWorker(async () => {
  localCalls += 1;
  return { schema: 'izakhono.agent-worker/v1', status: 'idle', progressed: 0, recovered: 0, plans: [] };
});
assert.equal(localCalls, 1);
assert.equal(localResult.status, 'completed');
assert.equal(localResult.workerResult.status, 'idle');
assert.ok(localResult.evidence.some((item) => item.name === 'queue-storage' && item.status === 'local-fallback'));

const rpcCalls = [];
const queueFactory = () => ({
  enqueue: async (args) => { rpcCalls.push(['enqueue', args]); return { job_id: 'job-2', status: 'queued' }; },
  claim: async (args) => { rpcCalls.push(['claim', args]); return { job_id: 'job-2', lease_token: 'lease-2', attempts: 1 }; },
  complete: async (args) => { rpcCalls.push(['complete', args]); return { job_id: 'job-2', status: 'completed' }; },
  heartbeat: async (args) => { rpcCalls.push(['heartbeat', args]); return { job_id: 'job-2' }; },
  fail: async (args) => { rpcCalls.push(['fail', args]); return { job_id: 'job-2', status: 'queued' }; },
});
let durableWorkerCalls = 0;
const durableResult = await runContinuousWorker(async () => {
  durableWorkerCalls += 1;
  return { schema: 'izakhono.agent-worker/v1', status: 'progressed', progressed: 2, recovered: 0, plans: [] };
}, {
  env: {
    IZAKHONO_SUPABASE_URL: 'https://example.supabase.co',
    IZAKHONO_SUPABASE_SERVICE_ROLE_KEY: 'secret',
    GITHUB_RUN_ID: '123',
    GITHUB_RUN_ATTEMPT: '2',
  },
  queueFactory,
});
assert.equal(durableWorkerCalls, 1);
assert.equal(durableResult.queueJobId, 'job-2');
assert.deepEqual(rpcCalls.map((call) => call[0]), ['enqueue', 'claim', 'complete']);
assert.equal(rpcCalls[0][1].p_job_key, 'autonomy-agent-worker-tick:123:2');
assert.ok(durableResult.evidence.some((item) => item.name === 'durable-job-completed'));

let failCalls = [];
await assert.rejects(
  () => runContinuousWorker(async () => { throw new Error('test-worker-failure'); }, {
    env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret' },
    queueFactory: () => ({
      enqueue: async () => ({ job_id: 'job-3' }),
      claim: async () => ({ job_id: 'job-3', lease_token: 'lease-3' }),
      complete: async () => { throw new Error('should-not-complete'); },
      heartbeat: async () => ({ job_id: 'job-3' }),
      fail: async (args) => { failCalls.push(args); return { status: 'queued' }; },
    }),
  }),
  /test-worker-failure/,
);
assert.equal(failCalls.length, 1);
assert.equal(failCalls[0].p_error, 'test-worker-failure');

await assert.rejects(
  () => runContinuousWorker(async () => ({ status: 'idle' }), { env: { SUPABASE_URL: 'https://example.supabase.co' } }),
  /requires-url-and-service-role-key/,
);
await assert.rejects(
  () => runContinuousWorker(async () => ({ status: 'idle' }), { env: { IZAKHONO_REQUIRE_DURABLE_QUEUE: 'true' } }),
  /durable-worker-queue-required-but-credentials-missing/,
);
console.log('[PASS] Continuous execution uses durable leases when configured and fails jobs for retry on worker errors.');
