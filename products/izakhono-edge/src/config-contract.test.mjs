import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { canonicalJson, validateEdgeConfig, configDigest, signEdgeConfig, verifyEdgeConfig } from "./config-contract.mjs";

const config = {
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
  }],
  providers: { dns: "knot-primary", gateway: "caddy-owned" }
};

test("valid tenant edge config passes", () => {
  assert.deepEqual(validateEdgeConfig(config), { valid: true, errors: [] });
});

test("canonical JSON is stable across object key order", () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }));
});

test("route outside tenant zone is rejected", () => {
  const invalid = structuredClone(config);
  invalid.routes[0].hostname = "other.example.org";
  assert.equal(validateEdgeConfig(invalid).valid, false);
});

test("non-HTTPS origin is rejected", () => {
  const invalid = structuredClone(config);
  invalid.routes[0].origin = "http://origin.example.net";
  assert.equal(validateEdgeConfig(invalid).valid, false);
});

test("duplicate hostnames are rejected", () => {
  const invalid = structuredClone(config);
  invalid.routes.push({ ...invalid.routes[0] });
  assert.equal(validateEdgeConfig(invalid).valid, false);
});

test("config digest is deterministic", () => {
  assert.equal(configDigest(config), configDigest(structuredClone(config)));
});

test("Ed25519 envelope verifies and detects tampering", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const envelope = signEdgeConfig(config, privateKey);
  assert.equal(verifyEdgeConfig(config, envelope, publicKey).valid, true);
  const tampered = structuredClone(config);
  tampered.routes[0].cacheMode = "public-cache";
  assert.equal(verifyEdgeConfig(tampered, envelope, publicKey).valid, false);
});

test("invalid configuration cannot be signed", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const invalid = structuredClone(config);
  invalid.tenantId = "../other-tenant";
  assert.throws(() => signEdgeConfig(invalid, privateKey), /invalid edge config/);
});
