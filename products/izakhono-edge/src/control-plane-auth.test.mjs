import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTenantRequest, withTenantTransaction } from "./control-plane-auth.mjs";

const tenantId = "6b8f4b6a-1a5d-4d13-9a54-2d7c8b9f1023";
const token = "valid.signed.token";
const makeRequest = (authorization = `Bearer ${token}`) =>
  new Request("https://edge-control.invalid/v1/tenants/" + tenantId + "/zones", {
    headers: authorization ? { authorization } : {}
  });

const adapters = {
  verifyAccessToken: async (value) => {
    assert.equal(value, token);
    return { sub: "user-123", scopes: ["edge:read"] };
  },
  findTenantMembership: async ({ subject, tenantId: requested }) => ({
    subject, tenantId: requested, role: "admin", status: "active"
  })
};

test("resolves tenant context only after token verification and server-side membership lookup", async () => {
  const result = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: tenantId, ...adapters
  });
  assert.equal(result.authorized, true);
  assert.equal(result.context.subject, "user-123");
  assert.equal(result.context.tenantId, tenantId);
  assert.equal(result.context.role, "admin");
});

test("rejects a client-selected invalid tenant identifier before membership lookup", async () => {
  let lookedUp = false;
  const result = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: "not-a-uuid",
    ...adapters,
    findTenantMembership: async () => { lookedUp = true; }
  });
  assert.equal(result.authorized, false);
  assert.equal(result.reason, "invalid_tenant_selector");
  assert.equal(lookedUp, false);
});

test("rejects missing bearer credentials", async () => {
  const result = await authorizeTenantRequest({
    request: makeRequest(""), requestedTenantId: tenantId, ...adapters
  });
  assert.equal(result.authorized, false);
  assert.equal(result.reason, "missing_or_invalid_bearer_token");
});

test("rejects failed token verification without querying membership", async () => {
  let lookedUp = false;
  const result = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: tenantId,
    verifyAccessToken: async () => { throw new Error("invalid"); },
    findTenantMembership: async () => { lookedUp = true; }
  });
  assert.equal(result.authorized, false);
  assert.equal(lookedUp, false);
});

test("rejects inactive or mismatched membership", async () => {
  const result = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: tenantId,
    verifyAccessToken: async () => ({ sub: "user-123" }),
    findTenantMembership: async () => ({
      subject: "other-user", tenantId, role: "admin", status: "active"
    })
  });
  assert.equal(result.authorized, false);
  assert.equal(result.reason, "tenant_membership_denied");
});

test("sets transaction-local tenant context and commits", async () => {
  const calls = [];
  const client = {
    query: async (...args) => { calls.push(args); return { rows: [] }; },
    release: () => calls.push(["RELEASE"])
  };
  const pool = { connect: async () => client };
  const auth = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: tenantId, ...adapters
  });
  const value = await withTenantTransaction({
    pool, tenantContext: auth.context
  }, async (db, context) => {
    assert.equal(db, client);
    assert.equal(context.tenantId, tenantId);
    return "ok";
  });
  assert.equal(value, "ok");
  assert.deepEqual(calls[0], ["BEGIN"]);
  assert.deepEqual(calls[1], ["SELECT set_config($1, $2, true)", ["izakhono.tenant_id", tenantId]]);
  assert.deepEqual(calls[2], ["COMMIT"]);
  assert.deepEqual(calls[3], ["RELEASE"]);
});

test("rolls back on operation failure and always releases connection", async () => {
  const calls = [];
  const client = {
    query: async (sql) => { calls.push(sql); },
    release: () => calls.push("RELEASE")
  };
  const auth = await authorizeTenantRequest({
    request: makeRequest(), requestedTenantId: tenantId, ...adapters
  });
  await assert.rejects(
    withTenantTransaction({ pool: { connect: async () => client }, tenantContext: auth.context },
      async () => { throw new Error("operation failed"); }),
    /operation failed/
  );
  assert.deepEqual(calls, ["BEGIN", "SELECT set_config($1, $2, true)", "ROLLBACK", "RELEASE"]);
});

test("rejects forged tenant context objects", async () => {
  const pool = { connect: async () => { throw new Error("must not connect"); } };
  await assert.rejects(
    withTenantTransaction({ pool, tenantContext: { tenantId } }, async () => {}),
    /verified tenant authorization context/
  );
});
