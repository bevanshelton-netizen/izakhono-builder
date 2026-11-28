import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-agent-test-'));
process.env.IZAKHONO_AGENT_STATE_PATH = path.join(dir, 'state.json');
process.env.IZAKHONO_AGENT_QUEUE_PATH = path.join(dir, 'queue.json');
process.env.IZAKHONO_BUILD_ARTIFACT_ROOT = path.join(dir, 'artifacts');
process.env.IZAKHONO_AGENT_MAX_STEPS_PER_RUN = '25';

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

// Simulate a process restart after a step was checkpointed as running.
// Recovery must block for reconciliation instead of replaying a possible side effect.
const interruptedPlanId = 'interrupted-plan-fixture';
state.plans[interruptedPlanId] = {
  schema: 'izakhono.agent-plan/v1',
  planId: interruptedPlanId,
  goal: 'Recover an interrupted operation safely',
  status: 'running',
  steps: [{
    id: 'side-effect-step',
    title: 'Potential external side effect',
    action: 'builder-generate',
    status: 'running',
    dependsOn: [],
    startedAt: new Date().toISOString(),
  }],
};
const queue = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, 'utf8'));
queue.items.push({
  id: 'interrupted-queue-fixture',
  planId: interruptedPlanId,
  queuedAt: new Date().toISOString(),
  status: 'running',
});
fs.writeFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, JSON.stringify(state, null, 2) + '\n');
fs.writeFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n');

const recovered = await runAgentWorker();
assert.equal(recovered.recovered, 1);
const recoveredState = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
const interrupted = recoveredState.plans[interruptedPlanId];
assert.equal(interrupted.status, 'blocked');
assert.equal(interrupted.steps[0].status, 'blocked');
assert.equal(interrupted.steps[0].reason, 'worker-interrupted-step-requires-reconciliation');
const recoveredQueue = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, 'utf8'));
assert.equal(recoveredQueue.items.find((item) => item.planId === interruptedPlanId).status, 'blocked');


function addQueuedFixture(planId, action = 'plan-only', stepCount = 1) {
  const currentState = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
  const currentQueue = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, 'utf8'));
  const steps = Array.from({ length: stepCount }, (_, index) => ({
    id: `${planId}-step-${index + 1}`,
    title: `Fixture step ${index + 1}`,
    action,
    status: 'queued',
    dependsOn: index ? [`${planId}-step-${index}`] : [],
  }));
  currentState.plans[planId] = {
    schema: 'izakhono.agent-plan/v1',
    planId,
    goal: `Test ${planId}`,
    status: 'queued',
    approvalRequired: false,
    steps,
  };
  currentQueue.items.push({
    id: `${planId}-queue`,
    planId,
    queuedAt: new Date().toISOString(),
    status: 'queued',
  });
  fs.writeFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, JSON.stringify(currentState, null, 2) + '\\n');
  fs.writeFileSync(process.env.IZAKHONO_AGENT_QUEUE_PATH, JSON.stringify(currentQueue, null, 2) + '\\n');
}

addQueuedFixture('throwing-adapter-fixture');
const thrown = await runAgentWorker({
  executeStep: async () => { throw new Error('simulated adapter exception'); },
});
assert.equal(thrown.progressed, 1);
const afterThrown = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
assert.equal(afterThrown.plans['throwing-adapter-fixture'].status, 'blocked');
assert.equal(afterThrown.plans['throwing-adapter-fixture'].steps[0].reason, 'agent-step-threw');
assert.equal(afterThrown.plans['throwing-adapter-fixture'].steps[0].result.error, 'simulated adapter exception');

addQueuedFixture('invalid-adapter-fixture');
const invalid = await runAgentWorker({ executeStep: async () => null });
const afterInvalid = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
assert.equal(afterInvalid.plans['invalid-adapter-fixture'].status, 'blocked');
assert.equal(afterInvalid.plans['invalid-adapter-fixture'].steps[0].reason, 'invalid-agent-adapter-response');

addQueuedFixture('bounded-step-fixture', 'plan-only', 2);
process.env.IZAKHONO_AGENT_MAX_STEPS_PER_RUN = 'not-a-number';
const bounded = await runAgentWorker({
  executeStep: async () => ({ status: 'completed', evidence: [{ name: 'fixture', status: 'passed' }] }),
});
const afterBounded = JSON.parse(fs.readFileSync(process.env.IZAKHONO_AGENT_STATE_PATH, 'utf8'));
assert.equal(afterBounded.plans['bounded-step-fixture'].status, 'completed');
assert.ok(afterBounded.plans['bounded-step-fixture'].steps.every((step) => step.status === 'completed'));
assert.ok(bounded.progressed >= 2);

console.log('[PASS] AI agent worker checkpoints, recovers interruptions, contains adapter errors, validates adapter responses, and safely handles invalid step limits.');
