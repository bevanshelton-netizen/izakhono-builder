import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTenantRequest } from "./control-plane-auth.mjs";
import { verifyRoute } from "./route-verification-service.mjs";

const tenantId = "6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023";
const routeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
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

function mockPool(overrides = {}) {
  const calls = [];
  const candidate = {
    id: routeId, hostname: "www.example.org", origin_url: "https://origin.example.net",
    zone_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", fqdn: "example.org",
    zone_status: "verified", ownership_verified_at: "2026-12-01T00:00:00.000Z",
    policy_status: "active"
  };
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.includes("set_config")) return { rows: [] };
      if (sql.includes("FROM edge.routes r") && sql.includes("FOR UPDATE OF")) {
        return { rows: [{ ...candidate, status: "pending", ...overrides.locked }] };
      }
      if (sql.includes("FROM edge.routes r")) return { rows: [{ ...candidate, ...overrides.candidate }] };
      if (sql.includes("FROM edge.certificates")) {
        return { rows: overrides.certificate === null ? [] : [{
          status: "issued", not_after: "2027-12-01T00:00:00.000Z", ...overrides.certificate
        }] };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { pool: { connect: async () => client }, calls };
}

const publicOrigin = async () => ({ addresses: ["93.184.216.34"] });
const fixedNow = () => new Date("2026-12-16T12:00:00.000Z");

test("verifies an eligible route but never activates public traffic", async () => {
  const { pool, calls } = mockPool();
  const result = await verifyRoute({
    pool, tenantContext: await contextFor(), routeId,
    inspectOrigin: publicOrigin, now: fixedNow
  });
  assert.deepEqual(result, {
    id: routeId, hostname: "www.example.org", status: "verified", publicActivation: false
  });
  assert.ok(calls.some((call) => call.sql?.includes("UPDATE edge.routes SET status = 'verified'")));
  const audit = calls.find((call) => call.sql?.includes("route.verify.passed"));
  assert.ok(audit);
  assert.equal(JSON.parse(audit.params[3]).publicActivation, false);
  assert.equal(calls.filter((call) => call.sql === "COMMIT").length, 2);
});

test("viewer cannot verify routes", async () => {
  const { pool, calls } = mockPool();
  await assert.rejects(
    verifyRoute({ pool, tenantContext: await contextFor("viewer"), routeId, inspectOrigin: publicOrigin }),
    (error) => error.code === "FORBIDDEN"
  );
  assert.equal(calls.length, 0);
});

test("unverified zone blocks route verification before origin inspection", async () => {
  const { pool } = mockPool({ candidate: { zone_status: "pending", ownership_verified_at: null } });
  let inspected = false;
  await assert.rejects(
    verifyRoute({ pool, tenantContext: await contextFor(), routeId,
      inspectOrigin: async () => { inspected = true; return { addresses: ["93.184.216.34"] }; } }),
    (error) => error.code === "ZONE_NOT_VERIFIED"
  );
  assert.equal(inspected, false);
});

test("draft WAF policy blocks verification", async () => {
  const { pool } = mockPool({ candidate: { policy_status: "draft" } });
  await assert.rejects(
    verifyRoute({ pool, tenantContext: await contextFor(), routeId, inspectOrigin: publicOrigin }),
    (error) => error.code === "WAF_POLICY_NOT_ACTIVE"
  );
});

test("private and loopback origin addresses are rejected", async () => {
  for (const address of ["127.0.0.1", "10.0.0.8", "192.168.1.10", "169.254.1.2", "::1", "fd00::1"]) {
    const { pool } = mockPool();
    await assert.rejects(
      verifyRoute({ pool, tenantContext: await contextFor(), routeId,
        inspectOrigin: async () => ({ addresses: ["93.184.216.34", address] }), now: fixedNow }),
      (error) => error.code === "ORIGIN_ADDRESS_NOT_PUBLIC"
    );
  }
});

test("origin inspection failure or empty answer fails closed", async () => {
  const { pool: failedPool } = mockPool();
  await assert.rejects(
    verifyRoute({ pool: failedPool, tenantContext: await contextFor(), routeId,
      inspectOrigin: async () => { throw new Error("resolver unavailable"); } }),
    (error) => error.code === "ORIGIN_INSPECTION_FAILED"
  );
  const { pool: emptyPool } = mockPool();
  await assert.rejects(
    verifyRoute({ pool: emptyPool, tenantContext: await contextFor(), routeId,
      inspectOrigin: async () => ({ addresses: [] }) }),
    (error) => error.code === "ORIGIN_ADDRESS_NOT_PUBLIC"
  );
});

test("certificate must be issued and unexpired", async () => {
  const cases = [
    { certificate: null },
    { certificate: { status: "pending" } },
    { certificate: { not_after: "2026-12-16T11:59:59.000Z" } }
  ];
  for (const options of cases) {
    const { pool } = mockPool(options);
    await assert.rejects(
      verifyRoute({ pool, tenantContext: await contextFor(), routeId,
        inspectOrigin: publicOrigin, now: fixedNow }),
      (error) => error.code === "CERTIFICATE_NOT_READY"
    );
  }
});

test("route must remain pending and unchanged between inspection and promotion", async () => {
  const { pool: activePool } = mockPool({ locked: { status: "active" } });
  await assert.rejects(
    verifyRoute({ pool: activePool, tenantContext: await contextFor(), routeId,
      inspectOrigin: publicOrigin, now: fixedNow }),
    (error) => error.code === "ROUTE_NOT_PENDING"
  );
  const { pool: changedPool } = mockPool({ locked: { origin_url: "https://changed.example.net" } });
  await assert.rejects(
    verifyRoute({ pool: changedPool, tenantContext: await contextFor(), routeId,
      inspectOrigin: publicOrigin, now: fixedNow }),
    (error) => error.code === "ROUTE_CHANGED_DURING_VERIFICATION"
  );
});

test("rejects unsafe origin schemes, credentials and nonstandard ports", async () => {
  for (const origin of [
    "http://origin.example.net", "https://user:pass@origin.example.net",
    "https://origin.example.net:8443", "https://localhost"
  ]) {
    const { pool } = mockPool({ candidate: { origin_url: origin } });
    await assert.rejects(
      verifyRoute({ pool, tenantContext: await contextFor(), routeId, inspectOrigin: publicOrigin }),
      (error) => error.code === "INVALID_ORIGIN"
    );
  }
});
