import assert from 'node:assert/strict';
import { runContinuousWorker } from './continuous-worker.mjs';

let calls = 0;
const result = await runContinuousWorker(async () => {
  calls += 1;
  return { schema: 'izakhono.agent-worker/v1', status: 'idle', progressed: 0, recovered: 0, plans: [] };
});
assert.equal(calls, 1, 'continuous worker action must invoke the worker exactly once');
assert.equal(result.status, 'completed');
assert.equal(result.workerResult.status, 'idle');
assert.deepEqual(result.evidence.map((item) => item.name), ['worker-exit-zero', 'worker-invoked']);
await assert.rejects(
  () => runContinuousWorker(async () => ({ status: 'complete' })),
  /continuous-worker-returned-invalid-result/,
);
console.log('[PASS] Continuous execution invokes the real worker and records its observed result.');
