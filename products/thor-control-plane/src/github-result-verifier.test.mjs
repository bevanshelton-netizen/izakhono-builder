import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubResultVerifier } from "./github-result-verifier.mjs";

const envelope = {
  taskId: "verify-01",
  projectId: "thor",
  repository: "bevanshelton-netizen/izakhono-builder",
  baseRef: "main",
  workRef: "thor/verify-01",
  allowedPaths: ["products/thor-control-plane/src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const result = {
  commitSha: "a".repeat(40),
  workRef: envelope.workRef,
  artifactDigest: "b".repeat(64),
  pullRequestUrl: "https://github.com/bevanshelton-netizen/izakhono-builder/pull/77",
  changedFiles: ["products/thor-control-plane/src/worker.mjs"],
  tests: [{ command: "node --test", exitCode: 0, durationMs: 20, output: "pass" }],
};
const pull = {
  number: 77,
  state: "open",
  draft: false,
  head: { sha: result.commitSha, ref: envelope.workRef, repo: { full_name: envelope.repository } },
  base: { ref: envelope.baseRef, repo: { full_name: envelope.repository } },
};

function adapter(overrides = {}) {
  return {
    async getCommit() { return { sha: result.commitSha }; },
    async getPullRequest() { return pull; },
    async listPullRequestFiles() { return [{ filename: result.changedFiles[0] }]; },
    ...overrides,
  };
}

test("GitHub verifier accepts exact commit, open PR, branches and complete changed-file evidence", async () => {
  const verify = createGitHubResultVerifier({ github: adapter() });
  assert.equal(await verify({ task: { workerEnvelope: envelope }, result }), true);
});

test("GitHub verifier rejects a PR whose head differs from the submitted commit", async () => {
  const verify = createGitHubResultVerifier({
    github: adapter({ async getPullRequest() { return { ...pull, head: { ...pull.head, sha: "c".repeat(40) } }; } }),
  });
  assert.equal(await verify({ task: { workerEnvelope: envelope }, result }), false);
});

test("GitHub verifier rejects incomplete or out-of-scope PR file evidence", async () => {
  const verify = createGitHubResultVerifier({
    github: adapter({ async listPullRequestFiles() { return []; } }),
  });
  assert.equal(await verify({ task: { workerEnvelope: envelope }, result }), false);
});

test("GitHub verifier rejects closed PRs and wrong base branches", async () => {
  const closed = createGitHubResultVerifier({
    github: adapter({ async getPullRequest() { return { ...pull, state: "closed" }; } }),
  });
  assert.equal(await closed({ task: { workerEnvelope: envelope }, result }), false);
  const wrongBase = createGitHubResultVerifier({
    github: adapter({ async getPullRequest() { return { ...pull, base: { ...pull.base, ref: "release" } }; } }),
  });
  assert.equal(await wrongBase({ task: { workerEnvelope: envelope }, result }), false);
});

test("GitHub verifier fails closed when GitHub evidence cannot be fetched", async () => {
  const verify = createGitHubResultVerifier({
    github: adapter({ async getCommit() { throw new Error("API unavailable"); } }),
  });
  assert.equal(await verify({ task: { workerEnvelope: envelope }, result }), false);
});
