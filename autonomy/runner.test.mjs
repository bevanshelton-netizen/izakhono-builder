import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-native-runner-'));
const autonomy = path.join(temp, 'autonomy');
fs.mkdirSync(autonomy, { recursive: true });
const manifest = {
  schema: 'izakhono.autonomy/v1',
  mode: 'continuous',
  executionPolicy: { creditsEnabled: false, artificialUsageMeter: false },
  policy: { maxRetries: 3, productionClaimsRequireEvidence: true },
  adapters: { builder: ['izakhono-native'] },
  queue: [
    { id: 'platform-foundation', title: 'Validate manifest', adapter: 'code', action: 'validate-manifest', dependsOn: [], evidence: ['manifest-valid'] },
    { id: 'continuous-worker', title: 'Execute native worker', adapter: 'code', action: 'run-worker', dependsOn: ['platform-foundation'], evidence: ['worker-cycle-executed'] },
  ],
};
fs.writeFileSync(path.join(autonomy, 'engine-manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(autonomy, 'agent-state.json'), JSON.stringify({
  schema: 'izakhono.agent-state/v1',
  plans: {
    plan_test: {
      schema: 'izakhono.agent-plan/v1',
      planId: 'plan_test',
      goal: 'Exercise a native builder worker cycle',
      status: 'queued',
      autonomy: true,
      approvalRequired: false,
      steps: [{ id: 'step_one', title: 'Write architecture evidence', action: 'plan-only', status: 'queued', dependsOn: [], evidence: ['architecture-recorded'] }],
    },
  },
}));
fs.writeFileSync(path.join(autonomy, 'agent-queue.json'), JSON.stringify({
  schema: 'izakhono.agent-queue/v1',
  items: [{ id: 'queue_test', planId: 'plan_test', status: 'queued' }],
}));

const runner = path.resolve('autonomy/runner.mjs');
const result = spawnSync(process.execPath, [runner], {
  cwd: temp,
  encoding: 'utf8',
  env: {
    ...process.env,
    IZAKHONO_AGENT_STATE_PATH: path.join(autonomy, 'agent-state.json'),
    IZAKHONO_AGENT_QUEUE_PATH: path.join(autonomy, 'agent-queue.json'),
    IZAKHONO_BUILD_ARTIFACT_ROOT: path.join(autonomy, 'build-artifacts'),
  },
});
assert.equal(result.status, 0, result.stderr || result.stdout);
const summary = JSON.parse(result.stdout);
assert.equal(summary.status, 'complete');
const runnerState = JSON.parse(fs.readFileSync(path.join(autonomy, 'state.json'), 'utf8'));
assert.equal(runnerState.tasks['continuous-worker'].status, 'completed');
assert.equal(runnerState.tasks['continuous-worker'].evidence[0].name, 'worker-cycle-executed');
assert.equal(runnerState.tasks['continuous-worker'].workerSummary.progressed, 1);
const agentState = JSON.parse(fs.readFileSync(path.join(autonomy, 'agent-state.json'), 'utf8'));
assert.equal(agentState.plans.plan_test.status, 'completed');
assert.ok(fs.existsSync(path.join(autonomy, 'build-artifacts', 'plan_test', 'architecture.json')));
console.log('[PASS] Continuous runner executes the IZAKHONO-native agent worker and records its evidence.');
