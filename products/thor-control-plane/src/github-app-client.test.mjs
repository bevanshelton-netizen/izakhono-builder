import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import { createGitHubAppClient, createGitHubAppClientFromEnv } from "./github-app-client.mjs";

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const now = Date.parse("2026-12-06T18:00:00.000Z");

test("GitHub App client signs a short-lived RS256 JWT and exchanges it for a single-repository token", async () => {
  const requests = [];
  const client = createGitHubAppClient({
    appId: "123456",
    privateKey: keys.privateKey,
    clock: () => now,
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      const auth = init.headers.authorization;
      assert.match(auth, /^Bearer /);
      const jwt = auth.slice("Bearer ".length);
      const [headerPart, payloadPart, signaturePart] = jwt.split(".");
      const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
      const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
      assert.deepEqual(header, { alg: "RS256", typ: "JWT" });
      assert.equal(payload.iss, "123456");
      assert.equal(payload.exp - payload.iat, 600);
      assert.equal(verify("RSA-SHA256", Buffer.from(headerPart + "." + payloadPart), keys.publicKey, Buffer.from(signaturePart, "base64url")), true);
      requests.push({ path: parsed.pathname, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
      if (parsed.pathname === "/repos/bevanshelton-netizen/izakhono-builder/installation") {
        return new Response(JSON.stringify({ id: 321, account: { login: "bevanshelton-netizen" } }), { status: 200 });
      }
      if (parsed.pathname === "/app/installations/321/access_tokens") {
        return new Response(JSON.stringify({
          token: "ghs_" + "x".repeat(40),
          expires_at: new Date(now + 3_600_000).toISOString(),
        }), { status: 201 });
      }
      throw new Error("Unexpected App API route: " + parsed.pathname);
    },
  });

  const installationId = await client.getInstallationId({
    owner: "bevanshelton-netizen",
    repository: "bevanshelton-netizen/izakhono-builder",
  });
  assert.equal(installationId, 321);
  const issued = await client.createInstallationAccessToken({
    installationId,
    repositories: ["izakhono-builder"],
    permissions: { contents: "read", metadata: "read" },
  });
  assert.match(issued.token, /^ghs_/);
  assert.deepEqual(requests.map(item => item.path), [
    "/repos/bevanshelton-netizen/izakhono-builder/installation",
    "/app/installations/321/access_tokens",
  ]);
  assert.deepEqual(requests[1].body, {
    repositories: ["izakhono-builder"],
    permissions: { contents: "read", metadata: "read" },
  });
});

test("GitHub App client rejects owner/repository mismatch and malformed token scope", async () => {
  const client = createGitHubAppClient({
    appId: "123456",
    privateKey: keys.privateKey,
    fetchImpl: async () => { throw new Error("must not call GitHub"); },
  });
  await assert.rejects(client.getInstallationId({
    owner: "someone-else",
    repository: "bevanshelton-netizen/izakhono-builder",
  }), error => error.code === "INVALID_REPOSITORY");
  await assert.rejects(client.createInstallationAccessToken({
    installationId: 123,
    repositories: ["repo-a", "repo-b"],
    permissions: { contents: "write" },
  }), error => error.code === "INVALID_TOKEN_REQUEST");
});

test("GitHub App client rejects invalid private keys and non-numeric App IDs", () => {
  assert.throws(() => createGitHubAppClient({ appId: "bad", privateKey: keys.privateKey }), error => error.code === "INVALID_APP_ID");
  assert.throws(() => createGitHubAppClient({ appId: "123", privateKey: "not a key" }), error => error.code === "INVALID_APP_PRIVATE_KEY");
});

test("GitHub App client can load credentials from the host environment contract", () => {
  const client = createGitHubAppClientFromEnv({
    THOR_GITHUB_APP_ID: "123456",
    THOR_GITHUB_APP_PRIVATE_KEY: keys.privateKey,
  }, { fetchImpl: async () => new Response("{}", { status: 200 }) });
  assert.equal(typeof client.getInstallationId, "function");
  assert.equal(typeof client.createInstallationAccessToken, "function");
});
