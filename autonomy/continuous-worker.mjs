import { runAgentWorker } from './ai-agent-worker.mjs';

/** Execute the real autonomous worker and preserve its observed outcome. */
export async function runContinuousWorker(worker = runAgentWorker) {
  if (typeof worker !== 'function') throw new TypeError('worker must be a function');
  const workerResult = await worker();
  const validStatuses = new Set(['progressed', 'recovered-interrupted-work', 'idle']);
  if (!workerResult || typeof workerResult !== 'object' || !validStatuses.has(workerResult.status)) {
    throw new Error('continuous-worker-returned-invalid-result');
  }
  return {
    status: 'completed',
    workerResult,
    evidence: [
      { name: 'worker-exit-zero', status: 'passed' },
      { name: 'worker-invoked', status: 'passed' },
    ],
  };
}
