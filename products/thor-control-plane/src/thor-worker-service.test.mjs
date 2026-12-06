import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { createThorWorkerRuntime, runThorWorkerService } from "./thor-worker-service.mjs";

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function environment() {
  return {
    THOR_WORKER_ID: "worker-01",
    THOR_WORKER_TOKEN: "worker-token-at-least-16",
    THOR_CONTROL_PLANE_URL: "https://thor.example",
    THOR_GITHUB_APP_ID: "123456",
    THOR_GITHUB_APP_PRIVATE_KEY: keys.privateKey,
    THOR_GITHUB_REPOSITORIES: JSON.stringify(["bevanshelton-netizen/izakhono-builder"]),
    IZAKHONO_LOCAL_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/chat",
    IZAKHONO_LOCAL_MODEL: "qwen2.5-coder:3b",
  };
}

test("THOR worker runtime wires local model, read checkout, host publisher and control-plane client", () => {
  const runtime = createThorWorkerRuntime({ env: environment(), fetchImpl: async () => new Response("{}", { status: 200 }) });
  assert.equal(runtime.workerId, "worker-01");
  assert.equal(runtime.pollIntervalMs, 5000);
  assert.equal(runtime.heartbeatIntervalMs, 20000);
  assert.equal(typeof runtime.controlPlane.claim, "function");
  assert.equal(typeof runtime.checkoutProvider.prepare, "function");
  assert.equal(typeof runtime.codeAgent.generate, "function");
  assert.equal(typeof runtime.publisher.publish, "function");
});

test("THOR worker runtime refuses to start without explicit repository scope", () => {
  const env = environment();
  delete env.THOR_GITHUB_REPOSITORIES;
  assert.throws(() => createThorWorkerRuntime({ env }), /THOR_GITHUB_REPOSITORIES/);
});

test("THOR worker service polls continuously and stops cleanly on shutdown", async () => {
  const controller = new AbortController();
  let cycles = 0;
  const runtime = {
    workerId: "worker-01",
    pollIntervalMs: 1000,
    heartbeatIntervalMs: 20000,
    controlPlane: {},
    checkoutProvider: {},
    codeAgent: {},
    publisher: {},
  };
  const result = await runThorWorkerService({
    runtime,
    signal: controller.signal,
    logger: { info() {}, warn() {}, error() {} },
    runOnce: async () => {
      cycles += 1;
      controller.abort();
      return { claimed: true, task: { id: "task-" + cycles, state: "succeeded" } };
    },
    sleep: async () => controller.abort(),
  });
  assert.equal(cycles, 1);
  assert.deepEqual(result, { status: "stopped", completedTasks: 1, failedTasks: 0 });
});

test("THOR worker service records failed tasks and keeps polling until stopped", async () => {
  const controller = new AbortController();
  let cycles = 0;
  const runtime = {
    workerId: "worker-01",
    pollIntervalMs: 1000,
    heartbeatIntervalMs: 20000,
    controlPlane: {},
    checkoutProvider: {},
    codeAgent: {},
    publisher: {},
  };
  const result = await runThorWorkerService({
    runtime,
    signal: controller.signal,
    logger: { info() {}, warn() {}, error() {} },
    runOnce: async () => {
      cycles += 1;
      if (cycles === 2) controller.abort();
      return cycles === 1
        ? { claimed: true, failed: true, error: "test failure", task: { id: "task-failed" } }
        : { claimed: true, task: { id: "task-ok", state: "succeeded" } };
    },
    sleep: async () => {},
  });
  assert.equal(cycles, 2);
  assert.deepEqual(result, { status: "stopped", completedTasks: 1, failedTasks: 1 });
});
