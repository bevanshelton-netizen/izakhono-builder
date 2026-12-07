import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitHubHostAdapter } from "./github-host-adapter.mjs";

const repository = "bevanshelton-netizen/izakhono-builder";
const envelope = {
  taskId: "task-publish-01",
  projectId: "thor",
  repository,
  baseRef: "main",
  workRef: "thor/task-publish-01",
  allowedPaths: ["products/thor-control-plane/src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const task = { id: envelope.taskId, projectId: envelope.projectId, title: "Publish adapter test", workerEnvelope: envelope };

test("GitHub host adapter publishes only scoped sandbox files and verifies the resulting PR", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "thor-github-publisher-"));
  const sourceFile = "products/thor-control-plane/src/generated.mjs";
  await mkdir(join(workspace, "products/thor-control-plane/src"), { recursive: true });
  await writeFile(join(workspace, sourceFile), "export const generated = true;\n");

  let commitSha = null;
  let pullRequestBody = null;
  const requests = [];
  const tokenBroker = {
    async withRepositoryToken({ repository: target, run }) {
      assert.equal(target, repository);
      return run({ token: "host-only-github-token-123456", sandboxAccess: false });
    },
  };
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const path = parsed.pathname;
    requests.push({ path, method: init.method || "GET", authorization: init.headers?.authorization });
    assert.equal(init.headers?.authorization, "Bearer host-only-github-token-123456");
    const body = init.body ? JSON.parse(init.body) : null;
    const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
    if (path.endsWith("/git/ref/heads/main")) return response({ object: { sha: "1".repeat(40) } });
    if (path.includes("/git/ref/heads/thor%2Ftask-publish-01")) return response({ message: "not found" }, 404);
    if (path.endsWith("/git/commits/" + "1".repeat(40))) return response({ tree: { sha: "2".repeat(40) } });
    if (path.endsWith("/git/blobs")) return response({ sha: "3".repeat(40) });
    if (path.endsWith("/git/trees")) {
      assert.equal(body.base_tree, "2".repeat(40));
      assert.deepEqual(body.tree.map(item => item.path), [sourceFile]);
      return response({ sha: "4".repeat(40) });
    }
    if (path.endsWith("/git/commits") && init.method === "POST") {
      assert.equal(body.parents[0], "1".repeat(40));
      commitSha = "5".repeat(40);
      return response({ sha: commitSha });
    }
    if (path.endsWith("/git/refs")) {
      assert.equal(body.ref, "refs/heads/" + envelope.workRef);
      return response({ ref: body.ref });
    }
    if (path.endsWith("/pulls") && (init.method || "GET") === "GET") return response([]);
    if (path.endsWith("/pulls") && init.method === "POST") {
      pullRequestBody = body;
      return response({
        number: 77,
        html_url: "https://github.com/" + repository + "/pull/77",
        head: { sha: commitSha, ref: envelope.workRef, repo: { full_name: repository } },
        base: { ref: envelope.baseRef, repo: { full_name: repository } },
        state: "open",
        draft: false,
      });
    }
    if (path.endsWith("/git/commits/" + commitSha)) return response({ sha: commitSha, tree: { sha: "4".repeat(40) } });
    if (path.endsWith("/pulls/77")) return response({
      number: 77, state: "open", draft: false,
      head: { sha: commitSha, ref: envelope.workRef, repo: { full_name: repository } },
      base: { ref: envelope.baseRef, repo: { full_name: repository } },
    });
    if (path.endsWith("/pulls/77/files")) return response([{ filename: sourceFile }]);
    throw new Error("Unexpected GitHub API request: " + path + " " + (init.method || "GET"));
  };

  try {
    const adapter = createGitHubHostAdapter({ tokenBroker, fetchImpl });
    const published = await adapter.publisher.publish({
      task,
      workspacePath: workspace,
      changedFiles: [sourceFile],
    });
    assert.equal(published.commitSha, commitSha);
    assert.equal(published.workRef, envelope.workRef);
    assert.equal(published.pullRequestUrl, "https://github.com/" + repository + "/pull/77");
    assert.deepEqual(published.changedFiles, [sourceFile]);
    assert.equal(pullRequestBody.head, envelope.workRef);
    assert.equal(await adapter.verify({ task, result: {
      ...published,
      artifactDigest: "a".repeat(64),
      tests: [{ command: "node --test", exitCode: 0, durationMs: 10, output: "pass" }],
    } }), true);
    assert.ok(requests.every(item => item.authorization === "Bearer host-only-github-token-123456"));
    assert.equal(JSON.stringify(published).includes("host-only-github-token"), false);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("GitHub host publisher rejects changed paths outside the task envelope before token use", async () => {
  let tokenRequested = false;
  const adapter = createGitHubHostAdapter({
    tokenBroker: { async withRepositoryToken() { tokenRequested = true; } },
    fetchImpl: async () => { throw new Error("must not call GitHub"); },
  });
  await assert.rejects(
    adapter.publisher.publish({
      task,
      workspacePath: "/tmp/not-used",
      changedFiles: ["README.md"],
    }),
  );
  assert.equal(tokenRequested, false);
});


test("GitHub host publisher stops before branch or PR writes after lease loss", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "thor-github-abort-"));
  const sourceFile = "products/thor-control-plane/src/generated.mjs";
  await mkdir(join(workspace, "products/thor-control-plane/src"), { recursive: true });
  await writeFile(join(workspace, sourceFile), "export const generated = true;\n");
  const controller = new AbortController();
  const paths = [];
  const adapter = createGitHubHostAdapter({
    tokenBroker: {
      async withRepositoryToken({ run }) {
        return run({ token: "host-only-github-token-123456", sandboxAccess: false });
      },
    },
    fetchImpl: async url => {
      const path = new URL(url).pathname;
      paths.push(path);
      if (path.endsWith("/git/ref/heads/main")) return new Response(JSON.stringify({ object: { sha: "1".repeat(40) } }), { status: 200 });
      if (path.endsWith("/git/commits/" + "1".repeat(40))) return new Response(JSON.stringify({ tree: { sha: "2".repeat(40) } }), { status: 200 });
      if (path.includes("/git/ref/heads/thor%2Ftask-publish-01")) return new Response("{}", { status: 404 });
      if (path.endsWith("/git/blobs")) {
        controller.abort(new Error("lease lost"));
        return new Response(JSON.stringify({ sha: "3".repeat(40) }), { status: 201 });
      }
      throw new Error("Unexpected API write after abort: " + path);
    },
  });
  try {
    await assert.rejects(adapter.publisher.publish({
      task,
      workspacePath: workspace,
      changedFiles: [sourceFile],
      signal: controller.signal,
    }), /lease loss/);
    assert.equal(paths.some(path => path.endsWith("/git/trees") || path.endsWith("/git/refs") || path.endsWith("/pulls")), false);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
