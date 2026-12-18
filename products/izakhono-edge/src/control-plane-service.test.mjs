import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTenantRequest } from "./control-plane-auth.mjs";
import { createZone, createRoute, listZones } from "./control-plane-service.mjs";

const tenantId = "6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023";
const request = new Request("https://edge-control.invalid", {
  headers: { authorization: "Bearer signed.token" }
});
async function contextFor(role = "admin") {
  const result = await authorizeTenantRequest({
    request,
    requestedTenantId: tenantId,
    verifyAccessToken: async () => ({ sub: "operator-1" }),
    findTenantMembership: async ({ subject, tenantId: id }) => ({
      subject, tenantId: id, role, status: "active"
    })
  });
  return result.context;
}
function mockPool({ failOnInsert = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql === "SELECT gen_random_uuid() AS id") return { rows: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }] };
      if (sql.includes("FROM edge.zones z")) return { rows: [{ fqdn: "example.org", policy_status: "active" }] };
      if (sql.includes("INSERT INTO edge.audit_events")) return { rows: [] };
      if (sql.includes("INSERT INTO edge.zones")) {
        if (failOnInsert) throw new Error("db insert failed");
        return { rows: [{ id: params[0], fqdn: params[2], status: "pending" }] };
      }
      if (sql.includes("INSERT INTO edge.routes")) {
        if (failOnInsert) throw new Error("db insert failed");
        return { rows: [{ id: params[0], hostname: params[3], status: "pending" }] };
      }
      if (sql.includes("SELECT id, fqdn")) return { rows: [{ fqdn: "example.org" }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { pool: { connect: async () => client }, calls };
}

test("zone creation is pending, tenant-scoped and audited in the same transaction", async () => {
  const { pool, calls } = mockPool();
  const result = await createZone({ pool, tenantContext: await contextFor(), fqdn: "example.org" });
  assert.equal(result.status, "pending");
  const auditIndex = calls.findIndex((c) => c.sql?.includes("INSERT INTO edge.audit_events"));
  const insertIndex = calls.findIndex((c) => c.sql?.includes("INSERT INTO edge.zones"));
  assert.ok(auditIndex > 0 && auditIndex < insertIndex);
  assert.ok(calls.some((c) => c.sql?.includes("set_config") && c.params?.[1] === tenantId));
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("viewer cannot create a zone", async () => {
  const { pool, calls } = mockPool();
  await assert.rejects(
    createZone({ pool, tenantContext: await contextFor("viewer"), fqdn: "example.org" }),
    (error) => error.code === "FORBIDDEN"
  );
  assert.equal(calls.length, 0);
});

test("rejects malformed zone names before database access", async () => {
  const { pool, calls } = mockPool();
  await assert.rejects(
    createZone({ pool, tenantContext: await contextFor(), fqdn: "example.org.evil/path" }),
    (error) => error.code === "INVALID_INPUT"
  );
  assert.equal(calls.length, 0);
});

test("route requires HTTPS and creates only a pending record", async () => {
  const { pool, calls } = mockPool();
  await assert.rejects(
    createRoute({
      pool, tenantContext: await contextFor(), zoneId: tenantId,
      hostname: "www.example.org", originUrl: "http://origin.example.net",
      wafPolicyId: tenantId
    }),
    (error) => error.code === "INVALID_INPUT"
  );
  assert.equal(calls.length, 0);

  const result = await createRoute({
    pool, tenantContext: await contextFor(), zoneId: tenantId,
    hostname: "www.example.org", originUrl: "https://origin.example.net",
    wafPolicyId: tenantId, cacheMode: "bypass"
  });
  assert.equal(result.status, "pending");
  assert.ok(calls.some((c) => c.sql?.includes("INSERT INTO edge.routes") && c.params[4] === "https://origin.example.net"));
});

test("database failure rolls back audit and zone insert together", async () => {
  const { pool, calls } = mockPool({ failOnInsert: true });
  await assert.rejects(
    createZone({ pool, tenantContext: await contextFor(), fqdn: "example.org" }),
    /db insert failed/
  );
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("viewer can list zones but cannot request an excessive page size", async () => {
  const { pool, calls } = mockPool();
  const rows = await listZones({ pool, tenantContext: await contextFor("viewer") });
  assert.deepEqual(rows, [{ fqdn: "example.org" }]);
  await assert.rejects(
    listZones({ pool, tenantContext: await contextFor("viewer"), limit: 1000 }),
    (error) => error.code === "INVALID_INPUT"
  );
  assert.ok(calls.some((c) => c.sql?.includes("FROM edge.zones")));
});

test("rejects a route hostname outside its tenant zone before audit or insert", async () => {
  const { pool, calls } = mockPool();
  const db = await contextFor();
  const result = await createRoute({
    pool, tenantContext: db, zoneId: tenantId, hostname: "example.org.attacker.net",
    originUrl: "https://origin.example.net", wafPolicyId: tenantId
  }).catch((error) => error);
  assert.equal(result.code, "INVALID_REFERENCE");
  assert.equal(calls.some((c) => c.sql?.includes("INSERT INTO edge.audit_events")), false);
  assert.equal(calls.some((c) => c.sql?.includes("INSERT INTO edge.routes")), false);
});
