import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { authorizeTenantRequest } from "./control-plane-auth.mjs";
import { signEdgeConfig } from "./config-contract.mjs";
import { publishSignedConfig } from "./config-revision-service.mjs";

const tenantId = "6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023";
const zoneId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const request = new Request("https://edge-control.invalid", {
  headers: { authorization: "Bearer signed.token" }
});
const { privateKey, publicKey } = generateKeyPairSync("ed25519");

async function contextFor(role = "admin") {
  const result = await authorizeTenantRequest({
    request, requestedTenantId: tenantId,
    verifyAccessToken: async () => ({ sub: "operator-1" }),
    findTenantMembership: async ({ subject, tenantId: id }) => ({
      subject, tenantId: id, role, status: "active"
    })
  });
  return result.context;
}

function makeConfig(revision = 1) {
  return {
    schemaVersion: 1, revision, tenantId: "tenant-one",
    zone: "example.org", createdAt: "2026-12-16T10:00:00.000Z",
    routes: [{
      hostname: "www.example.org", origin: "https://origin.example.net",
      wafPolicyId: "policy_001", cacheMode: "bypass"
    }]
  };
}

function mockPool({ latest = undefined, zoneStatus = "verified", routes = null } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("SELECT z.fqdn")) return {
        rows: [{ fqdn: "example.org", status: zoneStatus, tenant_slug: "tenant-one" }]
      };
      if (sql.includes("SELECT hostname, origin_url")) return {
        rows: routes ?? [{
          hostname: "www.example.org", origin_url: "https://origin.example.net",
          wafPolicyId: "policy_001", cache_mode: "bypass", status: "verified"
        }]
      };
      if (sql.includes("SELECT revision FROM edge.config_revisions")) {
        return { rows: latest === undefined ? [] : [{ revision: String(latest) }] };
      }
      if (sql.includes("INSERT INTO edge.config_revisions")) {
        return { rows: [{ id: "revision-id", revision: params[2], digest_sha256: params[4] }] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { pool: { connect: async () => client }, calls };
}

async function publish(pool, config = makeConfig(), context = undefined) {
  const envelope = signEdgeConfig(config, privateKey);
  return publishSignedConfig({
    pool, tenantContext: context ?? await contextFor(), zoneId, config, envelope,
    signingKeyId: "edge-signing-2026",
    resolvePublicKey: async ({ tenantId: id, keyId, purpose }) => {
      assert.equal(id, tenantId);
      assert.equal(keyId, "edge-signing-2026");
      assert.equal(purpose, "izakhono-edge-config");
      return publicKey;
    }
  });
}

test("publishes verified signed config as immutable revision and audits it", async () => {
  const { pool, calls } = mockPool();
  const result = await publish(pool);
  assert.equal(result.revision, 1);
  assert.ok(calls.some((call) => call.sql.includes("pg_advisory_xact_lock")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO edge.config_revisions")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO edge.audit_events")));
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("rejects a zone that has not passed ownership verification", async () => {
  const { pool, calls } = mockPool({ zoneStatus: "pending" });
  await assert.rejects(publish(pool), (error) => error.code === "ZONE_NOT_VERIFIED");
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO edge.config_revisions")), false);
  assert.ok(calls.some((call) => call.sql === "ROLLBACK"));
});

test("rejects altered configuration even when signed envelope is unchanged", async () => {
  const { pool, calls } = mockPool();
  const config = makeConfig();
  const envelope = signEdgeConfig(config, privateKey);
  config.routes[0].origin = "https://attacker.example.net";
  await assert.rejects(publishSignedConfig({
    pool, tenantContext: await contextFor(), zoneId, config, envelope,
    signingKeyId: "edge-signing-2026",
    resolvePublicKey: async () => publicKey
  }), (error) => error.code === "INVALID_SIGNATURE");
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO edge.config_revisions")), false);
});

test("requires exact match with verified route state", async () => {
  const { pool, calls } = mockPool({ routes: [] });
  await assert.rejects(publish(pool), (error) => error.code === "ROUTE_SET_MISMATCH");
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO edge.config_revisions")), false);
});

test("rejects stale or replayed revision numbers", async () => {
  const { pool, calls } = mockPool({ latest: 4 });
  await assert.rejects(publish(pool, makeConfig(4)), (error) => error.code === "NON_MONOTONIC_REVISION");
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO edge.config_revisions")), false);
});

test("viewer cannot publish configuration", async () => {
  const { pool, calls } = mockPool();
  await assert.rejects(publish(pool, makeConfig(), await contextFor("viewer")),
    (error) => error.code === "FORBIDDEN");
  assert.equal(calls.length, 0);
});
