import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { signEdgeConfig } from "./config-contract.mjs";
import { publishSignedConfig } from "./config-publisher.mjs";

const baseConfig = {
  schemaVersion: 1,
  revision: 1,
  tenantId: "tenant_kora",
  zone: "streamkoraafrica.com",
  createdAt: "2026-12-15T12:00:00.000Z",
  routes: [{
    hostname: "www.streamkoraafrica.com",
    origin: "https://origin.example.net",
    wafPolicyId: "waf_public_v1",
    cacheMode: "static-only"
  }]
};

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "izakhono-edge-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const keys = generateKeyPairSync("ed25519");
  return { dir, ...keys };
}

test("publishes a valid signed tenant config atomically", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const envelope = signEdgeConfig(baseConfig, privateKey);
  const result = await publishSignedConfig({ config: baseConfig, envelope, publicKey, outputDir: dir });
  assert.equal(result.published, true);
  const stored = JSON.parse(await fs.readFile(path.join(dir, "tenant_kora.json"), "utf8"));
  assert.equal(stored.revision, 1);
  assert.equal(stored.signature.digest, envelope.digest);
});

test("rejects an invalid signature without writing", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const envelope = signEdgeConfig(baseConfig, privateKey);
  const altered = structuredClone(baseConfig);
  altered.routes[0].origin = "https://attacker.example.org";
  const result = await publishSignedConfig({ config: altered, envelope, publicKey, outputDir: dir });
  assert.equal(result.published, false);
  assert.equal(result.reason, "invalid_signature");
  await assert.rejects(fs.access(path.join(dir, "tenant_kora.json")));
});

test("rejects replay and stale revisions", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const firstEnvelope = signEdgeConfig(baseConfig, privateKey);
  assert.equal((await publishSignedConfig({ config: baseConfig, envelope: firstEnvelope, publicKey, outputDir: dir })).published, true);
  const replay = await publishSignedConfig({ config: baseConfig, envelope: firstEnvelope, publicKey, outputDir: dir });
  assert.equal(replay.reason, "revision_not_newer");
  const stale = { ...baseConfig, revision: 0 };
  assert.equal((await publishSignedConfig({ config: stale, envelope: firstEnvelope, publicKey, outputDir: dir })).published, false);
});

test("accepts a strictly newer signed revision", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const firstEnvelope = signEdgeConfig(baseConfig, privateKey);
  await publishSignedConfig({ config: baseConfig, envelope: firstEnvelope, publicKey, outputDir: dir });
  const next = { ...baseConfig, revision: 2 };
  const nextEnvelope = signEdgeConfig(next, privateKey);
  const result = await publishSignedConfig({ config: next, envelope: nextEnvelope, publicKey, outputDir: dir });
  assert.equal(result.published, true);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, "tenant_kora.json"), "utf8")).revision, 2);
});

test("invalid configuration is rejected before filesystem publication", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const invalid = { ...baseConfig, tenantId: "../tenant_escape" };
  const envelope = { algorithm: "Ed25519", digest: "0".repeat(64), signature: "invalid" };
  const result = await publishSignedConfig({ config: invalid, envelope, publicKey, outputDir: dir });
  assert.equal(result.reason, "invalid_config");
  assert.deepEqual(await fs.readdir(dir), []);
});

test("serializes concurrent publications for the same tenant", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  const envelope = signEdgeConfig(baseConfig, privateKey);
  const results = await Promise.all([
    publishSignedConfig({ config: baseConfig, envelope, publicKey, outputDir: dir }),
    publishSignedConfig({ config: baseConfig, envelope, publicKey, outputDir: dir })
  ]);
  assert.equal(results.filter((result) => result.published).length, 1);
  assert.equal(results.filter((result) => result.reason === "publication_in_progress" || result.reason === "revision_not_newer").length, 1);
});

test("fails closed when a tenant publication lock already exists", async (t) => {
  const { dir, privateKey, publicKey } = await fixture(t);
  await fs.writeFile(path.join(dir, "tenant_kora.json.lock"), "held", { flag: "wx" });
  const envelope = signEdgeConfig(baseConfig, privateKey);
  const result = await publishSignedConfig({ config: baseConfig, envelope, publicKey, outputDir: dir });
  assert.equal(result.published, false);
  assert.equal(result.reason, "publication_in_progress");
});
