import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { inferPlanSteps } from './ai-agent-planner.mjs';

const root = process.cwd();
const requestedSamples = Number(process.env.IZAKHONO_BENCHMARK_SAMPLE_COUNT || 4);
const sampleCount = Number.isInteger(requestedSamples) ? Math.max(2, Math.min(8, requestedSamples)) : 4;
const requestedRepetitions = Number(process.env.IZAKHONO_BENCHMARK_REPETITIONS || 3);
const repetitions = Number.isInteger(requestedRepetitions) ? Math.max(3, Math.min(8, requestedRepetitions)) : 3;
const goal = process.env.IZAKHONO_BENCHMARK_GOAL || 'Build a professional community organisation website with clear services, contact information and accessible responsive layout';
const requestedConcurrency = Number(process.env.IZAKHONO_BENCHMARK_CONCURRENCY || 4);
const benchmarkConcurrency = Number.isInteger(requestedConcurrency) ? Math.max(1, Math.min(16, requestedConcurrency)) : 4;

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function runScenario(concurrency, label, repetition) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `izakhono-benchmark-${label}-`));
  const artifactRoot = path.join(dir, 'artifacts');
  const plans = Array.from({ length: sampleCount }, () => {
    const planId = crypto.randomUUID();
    return {
      schema: 'izakhono.agent-plan/v1',
      planId,
      goal,
      createdAt: new Date().toISOString(),
      status: 'queued',
      autonomy: true,
      approvalRequired: false,
      planningMode: 'native-goal-decomposition',
      steps: inferPlanSteps(goal),
    };
  });
  writeJson(path.join(dir, 'state.json'), {
    schema: 'izakhono.agent-state/v1',
    plans: Object.fromEntries(plans.map((plan) => [plan.planId, plan])),
  });
  writeJson(path.join(dir, 'queue.json'), {
    schema: 'izakhono.agent-queue/v1',
    items: plans.map((plan) => ({
      id: crypto.randomUUID(),
      planId: plan.planId,
      queuedAt: new Date().toISOString(),
      status: 'queued',
    })),
  });

  const started = performance.now();
  const child = spawnSync(process.execPath, ['autonomy/ai-agent-worker.mjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10 * 60 * 1000,
    env: {
      ...process.env,
      IZAKHONO_AGENT_STATE_PATH: path.join(dir, 'state.json'),
      IZAKHONO_AGENT_QUEUE_PATH: path.join(dir, 'queue.json'),
      IZAKHONO_BUILD_ARTIFACT_ROOT: artifactRoot,
      IZAKHONO_AGENT_CONCURRENCY: String(concurrency),
      IZAKHONO_AGENT_MAX_STEPS_PER_RUN: '25',
    },
  });
  const elapsedMs = performance.now() - started;
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`${label} benchmark failed: ${child.stderr || child.stdout}`);

  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const completed = plans.map((plan) => state.plans[plan.planId]);
  const accepted = plans.filter((plan) => {
    const result = state.plans[plan.planId];
    const artifact = path.join(artifactRoot, plan.planId, 'build-result.json');
    return result?.status === 'completed'
      && result.steps.every((step) => step.status === 'completed')
      && fs.existsSync(artifact);
  }).length;
  assert.equal(accepted, sampleCount, `${label} scenario must produce the same accepted deliverables`);
  const generationModes = completed.map((plan) =>
    plan?.steps?.find((step) => step.action === 'builder-generate')?.result?.generationMode || 'not-applicable'
  );
  const modelBackedAccepted = accepted === sampleCount && generationModes.every((mode) => mode === 'local-model');
  fs.rmSync(dir, { recursive: true, force: true });
  return {
    label,
    repetition,
    concurrency,
    sampleCount,
    accepted,
    elapsedMs: Math.round(elapsedMs),
    generationModes,
    modelBackedAccepted,
    workerOutput: child.stdout.trim(),
  };
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

function summarize(runs) {
  const values = runs.map((run) => run.elapsedMs);
  const middle = [...values].sort((a, b) => a - b);
  const medianMs = middle.length % 2
    ? middle[(middle.length - 1) / 2]
    : Math.round((middle[middle.length / 2 - 1] + middle[middle.length / 2]) / 2);
  return {
    repetitions: runs.length,
    medianMs,
    p90Ms: percentile(values, 0.9),
    minMs: Math.min(...values),
    maxMs: Math.max(...values),
    runs,
  };
}

const baselineRuns = [];
const acceleratedRuns = [];
for (let repetition = 0; repetition < repetitions; repetition += 1) {
  const baseline = () => runScenario(1, 'sequential-baseline', repetition + 1);
  const accelerated = () => runScenario(benchmarkConcurrency, 'parallel', repetition + 1);
  if (repetition % 2 === 0) {
    baselineRuns.push(baseline());
    acceleratedRuns.push(accelerated());
  } else {
    acceleratedRuns.push(accelerated());
    baselineRuns.push(baseline());
  }
}
const baseline = summarize(baselineRuns);
const accelerated = summarize(acceleratedRuns);
const speedup = baseline.medianMs / Math.max(1, accelerated.medianMs);
const measurementValid = baselineRuns.every((run) => run.modelBackedAccepted)
  && acceleratedRuns.every((run) => run.modelBackedAccepted);
const report = {
  schema: 'izakhono.ai-workforce-benchmark/v2',
  status: 'measured',
  taskClass: 'native-builder-website',
  acceptance: 'all plan steps completed and portable build-result artifact exists',
  workloadFidelity: measurementValid ? 'local-model-backed' : 'deterministic-fallback-or-mixed',
  measurementValidForFourXClaim: measurementValid,
  baseline,
  accelerated,
  speedup: Number(speedup.toFixed(2)),
  targetSpeedup: 4,
  targetAchieved: measurementValid && speedup >= 4,
  note: measurementValid
    ? 'Repeated model-backed measurements for this workload and runtime only; not a portfolio-wide performance claim.'
    : 'At least one accepted build used deterministic fallback rather than the configured local model. Timing is diagnostic only and is not valid evidence of the 4x target.',
};
console.log(JSON.stringify(report, null, 2));
