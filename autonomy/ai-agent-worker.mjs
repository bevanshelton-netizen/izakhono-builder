import fs from 'node:fs';
import path from 'node:path';
import { nextReadyStep } from './ai-agent.mjs';
import { runNodeAdapter } from './node-adapter.mjs';
import { runBuilderAdapter } from './builder-adapter.mjs';

const root = process.cwd();
const statePath = process.env.IZAKHONO_AGENT_STATE_PATH || path.join(root, 'autonomy', 'agent-state.json');
const queuePath = process.env.IZAKHONO_AGENT_QUEUE_PATH || path.join(root, 'autonomy', 'agent-queue.json');
const PARALLEL_SAFE_ACTIONS = new Set(['builder-validate', 'builder-security', 'builder-test']);
const NATIVE_BUILDER_ACTIONS = new Set([
  'run-worker', 'adapter-contract', 'plan-only', 'builder-scaffold',
  'builder-generate', 'builder-validate', 'builder-security',
  'builder-test', 'builder-package',
]);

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

async function execute(step, plan) {
  const nodeActions = new Set([
    'node-discovery', 'software-node-instantiation', 'node-heartbeat',
    'node-evidence', 'node-target', 'node-readiness', 'workload-schedule',
    'kora-workload-execute', 'kora-routing-acceptance',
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

  if (NATIVE_BUILDER_ACTIONS.has(step.action)) {
    return runBuilderAdapter({ ...step, action: step.action, planId: plan.planId, goal: plan.goal });
  }

  return { status: 'waiting', reason: `unsupported-agent-action:${step.action}` };
}

function applyResult(step, result, startedAt) {
  const evidence = result.evidence || [];
  step.durationMs = Math.max(0, Date.now() - startedAt);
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

async function processItem(item, plan, executeStep, maxStepsPerPlan, concurrency) {
  const planStartedAt = Date.now();
  item.status = 'running';
  plan.status = 'running';
  let progressed = 0;

  for (let count = 0; count < maxStepsPerPlan; count += 1) {
    const ready = plan.steps.filter((candidate) =>
      candidate.status === 'queued'
      && candidate.dependsOn.every((id) => plan.steps.find((entry) => entry.id === id)?.status === 'completed')
    );
    if (!ready.length) break;

    // Only explicitly declared, read-only Builder QA gates may share a plan
    // concurrently. Mutating build stages always run alone.
    const parallel = ready.filter((candidate) =>
      candidate.parallelSafe === true && PARALLEL_SAFE_ACTIONS.has(candidate.action)
    );
    const batch = parallel.length ? parallel.slice(0, concurrency) : [ready[0]];
    const executions = await Promise.all(batch.map(async (step) => {
      step.status = 'running';
      step.startedAt = new Date().toISOString();
      const startedAt = Date.now();
      let result;
      try {
        result = await executeStep(step, plan);
      } catch (error) {
        result = { status: 'failed', reason: error?.message || 'agent-step-threw' };
      }
      return { step, result, startedAt };
    }));

    for (const { step, result, startedAt } of executions) {
      applyResult(step, result, startedAt);
      progressed += 1;
      if (step.status === 'failed') {
        plan.status = 'blocked';
        item.status = 'blocked';
      } else if (step.status === 'waiting' && plan.status !== 'blocked') {
        plan.status = 'waiting';
        item.status = 'waiting';
      }
    }
    if (plan.status === 'blocked' || plan.status === 'waiting') break;
  }

  if (plan.status !== 'blocked' && plan.status !== 'waiting') {
    const remaining = plan.steps.some((candidate) => candidate.status !== 'completed');
    if (!remaining) {
      plan.status = 'completed';
      item.status = 'completed';
      plan.completedAt = new Date().toISOString();
      plan.durationMs = Math.max(0, Date.now() - planStartedAt);
    } else {
      plan.status = 'queued';
      item.status = 'queued';
    }
  }
  return progressed;
}

function boundedConcurrency(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 4;
  return Math.max(1, Math.min(16, Math.floor(parsed)));
}

async function runPool(items, concurrency, handler) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await handler(items[index]);
    }
  });
  await Promise.all(workers);
}

/**
 * Parallelises independent native-builder plans while preserving sequential
 * dependencies inside each plan. NODE/control-plane plans remain serial because
 * they may coordinate shared infrastructure state.
 *
 * Each plan has its own artifact workspace. The worker owns queue/state writes,
 * which occur once after all plan workers settle; individual tasks never race
 * on the shared JSON state files.
 */
export async function runAgentWorker(options = {}) {
  const runStartedAt = Date.now();
  const state = readJson(statePath, { schema: 'izakhono.agent-state/v1', plans: {} });
  const queue = readJson(queuePath, { schema: 'izakhono.agent-queue/v1', items: [] });
  const executeStep = options.executeStep || execute;
  const maxStepsPerPlan = Math.max(1, Number(options.maxStepsPerPlan || process.env.IZAKHONO_AGENT_MAX_STEPS_PER_RUN || 25));
  const concurrency = boundedConcurrency(options.concurrency ?? process.env.IZAKHONO_AGENT_CONCURRENCY ?? 4);
  const pending = queue.items.filter((entry) => entry.status === 'queued' || entry.status === 'running');
  const nativeParallel = [];
  const serial = [];

  for (const item of pending) {
    const plan = state.plans[item.planId];
    if (!plan || plan.status === 'completed' || plan.status === 'blocked') continue;
    if (plan.approvalRequired && !plan.approved) {
      item.status = 'awaiting_approval';
      plan.status = 'awaiting_approval';
      continue;
    }
    const nativeOnly = plan.steps.length > 0 && plan.steps.every((step) => NATIVE_BUILDER_ACTIONS.has(step.action));
    (nativeOnly ? nativeParallel : serial).push({ item, plan });
  }

  let progressed = 0;
  const planConcurrency = Math.min(concurrency, Math.max(1, nativeParallel.length));
  const stepConcurrency = Math.max(1, Math.floor(concurrency / planConcurrency));
  await runPool(nativeParallel, concurrency, async ({ item, plan }) => {
    progressed += await processItem(item, plan, executeStep, maxStepsPerPlan, stepConcurrency);
  });
  for (const { item, plan } of serial) {
    progressed += await processItem(item, plan, executeStep, maxStepsPerPlan, concurrency);
  }

  writeJson(statePath, state);
  writeJson(queuePath, queue);
  return {
    schema: 'izakhono.agent-worker/v1',
    status: progressed ? 'progressed' : 'idle',
    progressed,
    concurrency,
    parallelPlans: nativeParallel.length,
    serialPlans: serial.length,
    durationMs: Math.max(0, Date.now() - runStartedAt),
    plans: Object.values(state.plans).map((plan) => ({ planId: plan.planId, status: plan.status, durationMs: plan.durationMs ?? null })),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAgentWorker().then((result) => console.log(JSON.stringify(result, null, 2)));
}
