import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import { createGitHubWorkerVerifier } from "./github-worker-verifier.mjs";

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const repository = "bevanshelton-netizen/izakhono-builder";
const envelope = {
  taskId: "edge-verify-01",
  projectId: "thor",
  repository,
  baseRef: "main",
  workRef: "thor/edge-verify-01",
  allowedPaths: ["products/thor-control-plane/src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const task = { id: envelope.taskId, projectId: envelope.projectId, workerEnvelope: envelope };
const result = {
  commitSha: "a".repeat(40),
  workRef: envelope.workRef,
  artifactDigest: "b".repeat(64),
  pullRequestUrl: "https://github.com/" + repository + "/pull/88",
  changedFiles: ["products/thor-control-plane/src/worker.mjs"],
  tests: [{ command: "node --test", exitCode: 0, durationMs: 10, output: "pass" }],
};
const env = {
  THOR_GITHUB_APP_ID: "123456",
  THOR_GITHUB_APP_PRIVATE_KEY: keys.privateKey,
  THOR_PROJECT_POLICIES: JSON.stringify({ thor: { repository } }),
};

test("Cloudflare GitHub verifier signs PKCS1 App key JWT and verifies exact PR evidence", async () => {
  const requests = [];
  const verifier = createGitHubWorkerVerifier({
    clock: () => Date.parse("2026-12-06T18:00:00.000Z"),
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      const authorization = init.headers.authorization;
      const body = init.body ? JSON.parse(init.body) : null;
      if (parsed.pathname.endsWith("/installation") || parsed.pathname.endsWith("/access_tokens")) {
        const jwt = authorization.slice("Bearer ".length);
        const [headerPart, payloadPart, signaturePart] = jwt.split(".");
        const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
        const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
        assert.deepEqual(header, { alg: "RS256", typ: "JWT" });
        assert.equal(payload.iss, "123456");
        assert.equal(payload.exp - payload.iat, 600);
        assert.equal(verify("RSA-SHA256", Buffer.from(headerPart + "." + payloadPart), keys.publicKey, Buffer.from(signaturePart, "base64url")), true);
      } else {
        assert.match(authorization, /^Bearer ghs_/);
      }
      requests.push({ path: parsed.pathname, method: init.method || "GET", body });
      if (parsed.pathname === "/repos/" + repository + "/installation") {
        return new Response(JSON.stringify({ id: 456, account: { login: "bevanshelton-netizen" } }), { status: 200 });
      }
      if (parsed.pathname === "/app/installations/456/access_tokens") {
        assert.deepEqual(body, {
          repositories: ["izakhono-builder"],
          permissions: { contents: "read", pull_requests: "read", metadata: "read" },
        });
        return new Response(JSON.stringify({ token: "ghs_" + "z".repeat(40), expires_at: "2026-12-06T19:00:00.000Z" }), { status: 201 });
      }
      if (parsed.pathname === "/repos/" + repository + "/git/commits/" + result.commitSha) {
        assert.match(authorization, /^Bearer ghs_/);
        return new Response(JSON.stringify({ sha: result.commitSha }), { status: 200 });
      }
      if (parsed.pathname === "/repos/" + repository + "/pulls/88") {
        return new Response(JSON.stringify({
          number: 88, state: "open", draft: false,
          head: { sha: result.commitSha, ref: envelope.workRef, repo: { full_name: repository } },
          base: { ref: envelope.baseRef, repo: { full_name: repository } },
        }), { status: 200 });
      }
      if (parsed.pathname === "/repos/" + repository + "/pulls/88/files") {
        return new Response(JSON.stringify([{ filename: result.changedFiles[0] }]), { status: 200 });
      }
      throw new Error("Unexpected GitHub API path: " + parsed.pathname);
    },
  });
  assert.equal(await verifier.isConfigured(env), true);
  assert.equal(await verifier.verify({ task, result, env }), true);
  assert.equal(requests[0].path, "/repos/" + repository + "/installation");
  assert.equal(requests[1].method, "POST");
  assert.ok(requests.length >= 5);
});

test("Cloudflare GitHub verifier refuses unregistered repositories and missing credentials", async () => {
  const verifier = createGitHubWorkerVerifier({ fetchImpl: async () => { assert.fail("must not call GitHub"); } });
  assert.equal(await verifier.isConfigured({ ...env, THOR_PROJECT_POLICIES: "{}" }), false);
  assert.equal(await verifier.verify({ task, result, env: { THOR_PROJECT_POLICIES: "{}" } }), false);
});

test("Cloudflare GitHub verifier fails closed on mismatched PR evidence", async () => {
  const verifier = createGitHubWorkerVerifier({
    clock: () => Date.parse("2026-12-06T18:00:00.000Z"),
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === "/repos/" + repository + "/installation") {
        return new Response(JSON.stringify({ id: 456, account: { login: "bevanshelton-netizen" } }), { status: 200 });
      }
      if (parsed.pathname === "/app/installations/456/access_tokens") {
        return new Response(JSON.stringify({ token: "ghs_" + "z".repeat(40), expires_at: "2026-12-06T19:00:00.000Z" }), { status: 201 });
      }
      if (parsed.pathname.endsWith("/git/commits/" + result.commitSha)) return new Response(JSON.stringify({ sha: result.commitSha }), { status: 200 });
      if (parsed.pathname.endsWith("/pulls/88")) {
        return new Response(JSON.stringify({
          number: 88, state: "open", draft: false,
          head: { sha: "c".repeat(40), ref: envelope.workRef, repo: { full_name: repository } },
          base: { ref: envelope.baseRef, repo: { full_name: repository } },
        }), { status: 200 });
      }
      if (parsed.pathname.endsWith("/pulls/88/files")) return new Response(JSON.stringify([{ filename: result.changedFiles[0] }]), { status: 200 });
      throw new Error("Unexpected GitHub API path");
    },
  });
  assert.equal(await verifier.verify({ task, result, env }), false);
});
