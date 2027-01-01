import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-agent-test-'));
process.env.IZAKHONO_AGENT_STATE_PATH = path.join(dir, 'state.json');
process.env.IZAKHONO_AGENT_QUEUE_PATH = path.join(dir, 'queue.json');
process.env.IZAKHONO_BUILD_ARTIFACT_ROOT = path.join(dir, 'artifacts');
process.env.IZAKHONO_AGENT_MAX_STEPS_PER_RUN = '25';
process.env.IZAKHONO_AGENT_CONCURRENCY = '4';

const { createPlan, enqueue } = await import('./ai-agent.mjs');
const { runAgentWorker } = await import('./ai-agent-worker.mjs');

const plan = createPlan({
  goal: 'Test autonomous plan progression',
  steps: [
    { id: 'first', title: 'Record first step', action: 'plan-only', evidence: ['plan-recorded'] },
    { id: 'second', title: 'Record second step', action: 'plan-only', dependsOn: ['first'], evidence: ['plan-recorded'] },
  ],
});
assert.equal(plan.status, 'queued');

const queued = enqueue({ goal: 'Build a native web application artifact' });
assert.equal(queued.status, 'queued');

const result = await runAgentWorker();
assert.equal(result.status, 'progressed');
assert.ok(result.progressed >= 1);

const state = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
const queuedState = state.plans[queued.planId];
assert.equal(queuedState.status, 'completed');
assert.ok(queuedState.steps.every((step) => step.status === 'completed'));
assert.ok(queuedState.steps.every((step) => step.artifactPath));

const artifactDir = path.join(process.env.IZAKHONO_BUILD_ARTIFACT_ROOT, queued.planId);
assert.ok(fs.existsSync(path.join(artifactDir, 'architecture.json')));
assert.ok(fs.existsSync(path.join(artifactDir, 'package.json')));
assert.ok(fs.existsSync(path.join(artifactDir, 'index.mjs')));
assert.ok(fs.existsSync(path.join(artifactDir, 'build-result.json')));

// Verify real overlap across independent native-builder plans while each plan's
// own dependency chain remains sequential.
const parallelPlans = [
  createPlan({ goal: 'Parallel benchmark A', steps: [{ id: 'a', action: 'plan-only', title: 'A' }] }),
  createPlan({ goal: 'Parallel benchmark B', steps: [{ id: 'b', action: 'plan-only', title: 'B' }] }),
];
const queue = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, 'utf8'));
parallelPlans.forEach((p, index) => queue.items.push({
  id: `parallel-${index}`, planId: p.planId, queuedAt: new Date().toISOString(), status: 'queued',
}));
fs.writeFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, JSON.stringify(queue, null, 2) + '\\n');

let active = 0;
let maxActive = 0;
const parallelResult = await runAgentWorker({
  concurrency: 2,
  executeStep: async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 40));
    active -= 1;
    return { status: 'completed', evidence: [{ name: 'parallel-test', status: 'passed' }] };
  },
});
assert.equal(parallelResult.parallelPlans, 2);
assert.equal(parallelResult.concurrency, 2);
assert.ok(maxActive >= 2, `expected concurrent workers, observed maxActive=${maxActive}`);

const finalState = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
assert.ok(parallelPlans.every((p) => finalState.plans[p.planId].status === 'completed'));
console.log('[PASS] Native AI agent worker builds portable artifacts and parallelises independent plans safely.');
