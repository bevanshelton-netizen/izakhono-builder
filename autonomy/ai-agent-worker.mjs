import fs from 'node:fs';
import path from 'node:path';
import { nextReadyStep } from './ai-agent.mjs';
import { runNodeAdapter } from './node-adapter.mjs';
import { runBuilderAdapter } from './builder-adapter.mjs';

const root = process.cwd();
const statePath = process.env.IZAKHONO_AGENT_STATE_PATH || path.join(root, 'autonomy', 'agent-state.json');
const queuePath = process.env.IZAKHONO_AGENT_QUEUE_PATH || path.join(root, 'autonomy', 'agent-queue.json');

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function checkpoint(state, queue) {
  // Persist both ledgers at every transition so a process restart can reconcile
  // the exact step that was in flight instead of silently losing progress.
  writeJson(statePath, state);
  writeJson(queuePath, queue);
}

async function execute(step, plan) {
  const nodeActions = new Set([
    'node-discovery',
    'software-node-instantiation',
    'node-heartbeat',
    'node-evidence',
    'node-target',
    'node-readiness',
    'workload-schedule',
    'kora-workload-execute',
    'kora-routing-acceptance',
  ]);

  if (nodeActions.has(step.action)) {
    return runNodeAdapter(step.action, {
      taskTitle: step.title,
      evidenceRequired: step.evidence || [],
      requirements: step.requirements || {},
      workload: step.workload || undefined,
      selectedNode: step.selectedNode || undefined,
    });
  }

  const nativeBuilderActions = new Set([
    'run-worker',
    'adapter-contract',
    'plan-only',
    'builder-scaffold',
    'builder-generate',
    'builder-validate',
    'builder-security',
    'builder-test',
    'builder-package',
  ]);

  if (nativeBuilderActions.has(step.action)) {
    return runBuilderAdapter({
      ...step,
      action: step.action,
      planId: plan.planId,
      goal: plan.goal,
    });
  }

  return { status: 'waiting', reason: `unsupported-agent-action:${step.action}` };
}

function applyResult(step, result) {
  const evidence = result.evidence || [];
  if (['completed', 'assigned', 'ready', 'eligible', 'instantiated'].includes(result.status)) {
    step.status = 'completed';
    step.completedAt = new Date().toISOString();
    step.result = result;
    step.evidenceResult = evidence;
    if (result.selectedNode) step.selectedNode = result.selectedNode;
    if (result.artifactPath) step.artifactPath = result.artifactPath;
    return 'completed';
  }

  if (result.status === 'waiting') {
    step.status = 'waiting';
    step.reason = result.reason || 'capability-required';
    step.result = result;
    step.evidenceResult = evidence;
    return 'waiting';
  }

  step.status = 'failed';
  step.reason = result.reason || 'agent-step-failed';
  step.result = result;
  step.evidenceResult = evidence;
  return 'failed';
}

function blockInterruptedWork(state, queue) {
  let recovered = 0;
  for (const item of queue.items) {
    if (item.status !== 'queued' && item.status !== 'running') continue;
    const plan = state.plans[item.planId];
    if (!plan) continue;
    const interrupted = plan.steps.find((step) => step.status === 'running');
    if (!interrupted) continue;

    // The adapter may have performed an external side effect before the worker
    // died. Never replay it automatically: require evidence-based reconciliation.
    interrupted.status = 'blocked';
    interrupted.reason = 'worker-interrupted-step-requires-reconciliation';
    interrupted.interruptedAt = new Date().toISOString();
    plan.status = 'blocked';
    plan.blockReason = interrupted.reason;
    item.status = 'blocked';
    item.reason = interrupted.reason;
    recovered += 1;
  }
  return recovered;
}

export async function runAgentWorker(options = {}) {
  const executeStep = typeof options.executeStep === 'function' ? options.executeStep : execute;
  const state = readJson(statePath, { schema: 'izakhono.agent-state/v1', plans: {} });
  const queue = readJson(queuePath, { schema: 'izakhono.agent-queue/v1', items: [] });
  const recovered = blockInterruptedWork(state, queue);
  if (recovered) checkpoint(state, queue);
  let progressed = 0;

  for (const item of queue.items.filter((entry) => entry.status === 'queued' || entry.status === 'running')) {
    const plan = state.plans[item.planId];
    if (!plan || plan.status === 'completed' || plan.status === 'blocked') continue;
    if (plan.approvalRequired && !plan.approved) {
      item.status = 'awaiting_approval';
      plan.status = 'awaiting_approval';
      checkpoint(state, queue);
      continue;
    }

    item.status = 'running';
    plan.status = 'running';
    checkpoint(state, queue);

    const configuredMaxSteps = Number(process.env.IZAKHONO_AGENT_MAX_STEPS_PER_RUN ?? 25);
    const maxStepsPerPlan = Number.isFinite(configuredMaxSteps) && configuredMaxSteps > 0
      ? Math.max(1, Math.floor(configuredMaxSteps))
      : 25;
    let stepsThisPlan = 0;

    while (stepsThisPlan < maxStepsPerPlan) {
      const step = nextReadyStep(plan);
      if (!step) break;

      step.status = 'running';
      step.startedAt = new Date().toISOString();
      checkpoint(state, queue);

      let result;
      try {
        result = await executeStep(step, plan);
      } catch (error) {
        result = {
          status: 'failed',
          reason: 'agent-step-threw',
          error: error instanceof Error ? error.message : String(error),
        };
      }
      if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.status !== 'string') {
        result = { status: 'failed', reason: 'invalid-agent-adapter-response' };
      }
      applyResult(step, result);
      progressed += 1;
      stepsThisPlan += 1;
      checkpoint(state, queue);

      if (step.status === 'failed') {
        plan.status = 'blocked';
        item.status = 'blocked';
        item.reason = step.reason;
        checkpoint(state, queue);
        break;
      }
      if (step.status === 'waiting') {
        plan.status = 'waiting';
        item.status = 'waiting';
        item.reason = step.reason;
        checkpoint(state, queue);
        break;
      }
    }

    if (plan.status !== 'blocked' && plan.status !== 'waiting') {
      const remaining = plan.steps.some((candidate) => candidate.status !== 'completed');
      if (!remaining) {
        plan.status = 'completed';
        item.status = 'completed';
        plan.completedAt = new Date().toISOString();
      } else {
        plan.status = 'queued';
        item.status = 'queued';
      }
      checkpoint(state, queue);
    }
  }

  checkpoint(state, queue);
  return {
    schema: 'izakhono.agent-worker/v1',
    status: progressed ? 'progressed' : recovered ? 'recovered-interrupted-work' : 'idle',
    progressed,
    recovered,
    plans: Object.values(state.plans).map((plan) => ({ planId: plan.planId, status: plan.status })),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAgentWorker().then((result) => console.log(JSON.stringify(result, null, 2)));
}
