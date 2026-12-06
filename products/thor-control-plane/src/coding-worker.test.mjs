import assert from "node:assert/strict";
import test from "node:test";
import { runCodingWorkerOnce, createThorWorkerClient } from "./coding-worker.mjs";

const envelope = {
  taskId: "task-worker-01",
  projectId: "thor",
  repository: "bevanshelton-netizen/izakhono-builder",
  baseRef: "main",
  workRef: "thor/task-worker-01",
  allowedPaths: ["products/thor-control-plane/src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const task = { id: envelope.taskId, projectId: envelope.projectId, workerId: "worker-01", workerEnvelope: envelope };

test("coding worker joins claim, sandbox, scoped publication and completion", async () => {
  const calls = [];
  let sandboxCleaned = false;
  let checkoutCleaned = false;
  let generated = false;
  const controlPlane = {
    async claim(id) { calls.push(["claim", id]); return { claimed: true, task }; },
    async heartbeat() { calls.push(["heartbeat"]); return { heartbeat: "renewed" }; },
    async complete(id, worker, result) { calls.push(["complete", id, worker, result]); return { task: { id, state: "succeeded" } }; },
    async fail() { assert.fail("successful task must not fail"); },
  };
  const result = await runCodingWorkerOnce({
    controlPlane,
    workerId: "worker-01",
    heartbeatIntervalMs: 300000,
    codeAgent: { async generate(input) { generated = true; assert.equal(input.task.id, task.id); assert.equal(input.envelope.workRef, envelope.workRef); } },
    checkoutProvider: { async prepare() { return { sourcePath: "/tmp/checkout", async cleanup() { checkoutCleaned = true; } }; } },
    sandboxRunner: async input => {
      assert.equal(input.sourcePath, "/tmp/checkout");
      await input.prepareWorkspace({ workspacePath: "/tmp/sandbox/workspace", workerEnvelope: input.workerEnvelope, signal: input.signal });
      assert.equal(input.workerEnvelope.taskId, envelope.taskId);
      assert.equal(input.workerEnvelope.workRef, envelope.workRef);
      return {
        success: true,
        workspacePath: "/tmp/sandbox/workspace",
        changedFiles: ["products/thor-control-plane/src/worker.mjs"],
        artifactDigest: "a".repeat(64),
        tests: [{ command: "node --test", exitCode: 0, durationMs: 10, output: "pass" }],
        async cleanup() { sandboxCleaned = true; },
      };
    },
    publisher: { async publish(input) {
      assert.equal(input.workspacePath, "/tmp/sandbox/workspace");
      assert.deepEqual(input.changedFiles, ["products/thor-control-plane/src/worker.mjs"]);
      return {
        commitSha: "b".repeat(40),
        workRef: envelope.workRef,
        pullRequestUrl: "https://github.com/bevanshelton-netizen/izakhono-builder/pull/999",
        changedFiles: ["products/thor-control-plane/src/worker.mjs"],
      };
    } },
  });
  assert.equal(result.task?.state, "succeeded", JSON.stringify(result));
  assert.equal(calls[0][0], "claim");
  assert.equal(calls.at(-1)[0], "complete");
  assert.equal(sandboxCleaned, true);
  assert.equal(checkoutCleaned, true);
  assert.equal(generated, true);
});

test("coding worker refuses to publish failed sandbox output and reports failure", async () => {
  let published = false;
  let failed = false;
  const controlPlane = {
    async claim() { return { claimed: true, task }; },
    async heartbeat() { return { heartbeat: "renewed" }; },
    async complete() { assert.fail("failed sandbox must not complete"); },
    async fail(id, worker, error) { failed = true; return { task: { id, state: "queued", lastError: error } }; },
  };
  const result = await runCodingWorkerOnce({
    controlPlane,
    workerId: "worker-01",
    heartbeatIntervalMs: 300000,
    codeAgent: { async generate() {} },
    checkoutProvider: { async prepare() { return { sourcePath: "/tmp/checkout" }; } },
    sandboxRunner: async () => ({ success: false, cleanup: async () => {} }),
    publisher: { async publish() { published = true; return {}; } },
  });
  assert.equal(result.failed, true);
  assert.equal(failed, true);
  assert.equal(published, false);
});

test("coding worker does not publish after a lost lease", async () => {
  let published = false;
  const controlPlane = {
    async claim() { return { claimed: true, task }; },
    async heartbeat() { return { heartbeat: "lost" }; },
    async complete() { assert.fail("lost lease must not complete"); },
    async fail() { assert.fail("lost lease must not be reported using an expired lease"); },
  };
  const result = await runCodingWorkerOnce({
    controlPlane,
    workerId: "worker-01",
    heartbeatIntervalMs: 250,
    codeAgent: { async generate() {} },
    checkoutProvider: { async prepare() { return { sourcePath: "/tmp/checkout" }; } },
    sandboxRunner: async () => {
      await new Promise(resolve => setTimeout(resolve, 300));
      return { success: true, workspacePath: "/tmp/sandbox", changedFiles: ["x"], artifactDigest: "a".repeat(64), tests: [], cleanup: async () => {} };
    },
    publisher: { async publish() { published = true; return {}; } },
    // Force the lease check to fail on the heartbeat.
  });
  assert.equal(result.claimed, true);
  assert.equal(published, false);
});

test("worker API client keeps credentials in host-side Authorization headers", async () => {
  let captured;
  const client = createThorWorkerClient({
    baseUrl: "https://thor.example/",
    token: "worker-token-long-enough",
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ claimed: false, task: null }), { status: 200 });
    },
  });
  const response = await client.claim("worker-01");
  assert.equal(response.claimed, false);
  assert.equal(captured.url, "https://thor.example/v1/workers/claim");
  assert.equal(captured.init.headers.authorization, "Bearer worker-token-long-enough");
  assert.equal(captured.init.body, JSON.stringify({ workerId: "worker-01" }));
  assert.equal(captured.init.redirect, "error");
});
