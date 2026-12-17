import assert from "node:assert/strict";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { after, before, test } from "node:test";
import { createFieldServer, createFortressResolver } from "../src/server.mjs";

const token = "test-field-rep-token";
const hash = crypto.createHash("sha256").update(token).digest("hex");
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "iz-field-"));
const dataFile = path.join(tempDir, "events.json");
const server = createFieldServer({
  dataFile,
  staff: [{ id: "rep-01", role: "field_rep", token_sha256: hash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }]
});
let base;
before(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  await fs.rm(tempDir, { recursive: true, force: true });
});

const headers = {
  authorization: "Bearer " + token,
  "content-type": "application/json",
  "x-entity-id": "entity-a",
  "x-platform-id": "platform-a"
};

test("health endpoint exposes service readiness only", async () => {
  const response = await fetch(base + "/health");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, "izakhono-field-api");
});

test("sync rejects missing credentials and cross-tenant scope", async () => {
  const noAuth = await fetch(base + "/api/field/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: [] }) });
  assert.equal(noAuth.status, 400);
  const denied = await fetch(base + "/api/field/sync", { method: "POST", headers: { ...headers, "x-entity-id": "entity-b" }, body: JSON.stringify({ events: [] }) });
  assert.equal(denied.status, 403);
});

test("sync accepts scoped events once, reports duplicates and rejects invalid event", async () => {
  const event = { id: "evt-1", type: "customer.created", payload: { id: "cust-1", name: "Test Customer" } };
  const response = await fetch(base + "/api/field/sync", { method: "POST", headers, body: JSON.stringify({ events: [event, event, { id: "evt-bad", type: "order.confirmed", payload: {} }] }) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.accepted, ["evt-1"]);
  assert.deepEqual(result.duplicates, ["evt-1"]);
  assert.equal(result.rejected.length, 1);
  const saved = JSON.parse(await fs.readFile(dataFile, "utf8"));
  assert.equal(saved.events.length, 1);
  assert.equal(saved.events[0].entity_id, "entity-a");
});

test("order sync cannot promote a draft into a confirmed order", async () => {
  const response = await fetch(base + "/api/field/sync", {
    method: "POST", headers,
    body: JSON.stringify({ events: [{ id: "evt-order", type: "order.draft", payload: { customerId: "cust-1", status: "confirmed", lines: [{ productId: "sku-1", quantity: 1 }] } }] })
  });
  const result = await response.json();
  assert.equal(result.rejected.length, 1);
});

test("concurrent duplicate submissions remain idempotent", async () => {
  const event = { id: "evt-concurrent", type: "visit.planned", payload: { customerId: "cust-1" } };
  const send = () => fetch(base + "/api/field/sync", { method: "POST", headers, body: JSON.stringify({ events: [event] }) }).then(response => response.json());
  const results = await Promise.all([send(), send()]);
  assert.equal(results.reduce((sum, result) => sum + result.accepted.length, 0), 1);
  assert.equal(results.reduce((sum, result) => sum + result.duplicates.length, 0), 1);
});

test("server validates order quantities and line totals", async () => {
  const badQuantity = { id: "evt-order-qty", type: "order.draft", payload: { customerId: "cust-1", totalMinor: 0, lines: [{ productId: "sku-1", quantity: 0, unitPriceMinor: 100, lineTotalMinor: 0 }] } };
  const badTotal = { id: "evt-order-total", type: "order.draft", payload: { customerId: "cust-1", totalMinor: 1, lines: [{ productId: "sku-1", quantity: 1, unitPriceMinor: 100, lineTotalMinor: 100 }] } };
  const response = await fetch(base + "/api/field/sync", { method: "POST", headers, body: JSON.stringify({ events: [badQuantity, badTotal] }) });
  const result = await response.json();
  assert.equal(result.accepted.length, 0);
  assert.equal(result.rejected.length, 2);
});


test("manager summary is tenant-scoped and reports drafts as drafts", async () => {
  const event = { id: "evt-summary-order", type: "order.draft", payload: {
    customerId: "cust-1", totalMinor: 2500,
    lines: [{ productId: "sku-1", quantity: 1, unitPriceMinor: 2500, lineTotalMinor: 2500 }]
  } };
  await fetch(base + "/api/field/sync", { method: "POST", headers, body: JSON.stringify({ events: [event] }) });
  const managerHeaders = { ...headers, authorization: "Bearer " + token };
  const summary = await fetch(base + "/api/field/summary", { headers: managerHeaders });
  assert.equal(summary.status, 403); // field representatives cannot access manager reporting
  const managerServer = createFieldServer({
    dataFile,
    staff: [{ id: "manager-01", role: "manager", token_sha256: hash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }]
  });
  await new Promise(resolve => managerServer.listen(0, "127.0.0.1", resolve));
  try {
    const managerBase = "http://127.0.0.1:" + managerServer.address().port;
    const response = await fetch(managerBase + "/api/field/summary", { headers: managerHeaders });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.entityId, "entity-a");
    assert.equal(result.orderDraftCount, 1);
    assert.equal(result.orderDraftValueMinor, 2500);
    assert.equal(result.note.includes("not confirmed sales"), true);
    const otherTenant = await fetch(managerBase + "/api/field/summary", { headers: { ...managerHeaders, "x-entity-id": "entity-b" } });
    assert.equal(otherTenant.status, 403);
  } finally {
    await new Promise(resolve => managerServer.close(resolve));
  }
});


test("sync rejects malformed JSON and oversized request bodies", async () => {
  const malformed = await fetch(base + "/api/field/sync", { method: "POST", headers, body: "{not-json" });
  assert.equal(malformed.status, 400);
  const oversized = await fetch(base + "/api/field/sync", {
    method: "POST", headers,
    body: JSON.stringify({ events: [], padding: "x".repeat(520 * 1024) })
  });
  assert.equal(oversized.status, 413);
});

test("authenticated staff with an unrecognised role cannot sync", async () => {
  const restricted = createFieldServer({
    dataFile,
    staff: [{ id: "observer-01", role: "observer", token_sha256: hash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }]
  });
  await new Promise(resolve => restricted.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + restricted.address().port + "/api/field/sync", {
      method: "POST", headers, body: JSON.stringify({ events: [] })
    });
    assert.equal(response.status, 403);
  } finally {
    await new Promise(resolve => restricted.close(resolve));
  }
});

test("manager summary counts accepted events without returning customer payloads", async () => {
  const customer = { id: "evt-summary-customer", type: "customer.created", payload: { id: "cust-private", name: "Private Customer", phone: "0000000000" } };
  const visit = { id: "evt-summary-visit", type: "visit.planned", payload: { customerId: "cust-private" } };
  const summaryFile = path.join(tempDir, "summary-events.json");
  const manager = createFieldServer({
    dataFile: summaryFile,
    staff: [{ id: "manager-summary", role: "admin", token_sha256: hash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }]
  });
  await new Promise(resolve => manager.listen(0, "127.0.0.1", resolve));
  try {
    const managerBase = "http://127.0.0.1:" + manager.address().port;
    await fetch(managerBase + "/api/field/sync", { method: "POST", headers, body: JSON.stringify({ events: [customer, visit] }) });
    const response = await fetch(managerBase + "/api/field/summary", { headers });
    assert.equal(response.status, 200);
    const body = await response.text();
    const summary = JSON.parse(body);
    assert.equal(summary.customerCreatedCount, 1);
    assert.equal(summary.plannedVisitCount, 1);
    assert.equal(body.includes("Private Customer"), false);
    assert.equal(body.includes("0000000000"), false);
  } finally {
    await new Promise(resolve => manager.close(resolve));
  }
});


test("FORTRESS session identity maps a live tenant principal to FIELD scope", async () => {
  const authFile = path.join(tempDir, "fortress-auth-events.json");
  let calls = 0;
  const resolver = async req => {
    calls++;
    if (!req.headers.cookie?.includes("__Host-izakhono_session=session-token")) return null;
    return { id: "principal-01", role: "field_rep", tenant_id: "tenant-01", auth_source: "fortress",
      scopes: [{ entity_id: "entity-auth", platform_id: "platform-field" }] };
  };
  const authServer = createFieldServer({ dataFile: authFile, identityResolver: resolver, staff: [] });
  await new Promise(resolve => authServer.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + authServer.address().port + "/api/field/sync";
    const origin = "https://127.0.0.1:" + authServer.address().port;
    const response = await fetch(url, { method: "POST", headers: {
      "content-type": "application/json", "x-entity-id": "entity-auth", "x-platform-id": "platform-field",
      cookie: "__Host-izakhono_session=session-token; __Host-izakhono_csrf=csrf-value",
      "x-csrf-token": "csrf-value", origin
    }, body: JSON.stringify({ events: [] }) });
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
  } finally { await new Promise(resolve => authServer.close(resolve)); }
});

test("FORTRESS-authenticated FIELD writes fail closed on missing CSRF proof", async () => {
  const authServer = createFieldServer({ dataFile: path.join(tempDir, "csrf-events.json"), identityResolver: async () => ({
    id: "principal-02", role: "field_rep", auth_source: "fortress",
    scopes: [{ entity_id: "entity-auth", platform_id: "platform-field" }]
  }), staff: [] });
  await new Promise(resolve => authServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + authServer.address().port + "/api/field/sync", {
      method: "POST", headers: { ...headers, "x-entity-id": "entity-auth", "x-platform-id": "platform-field" },
      body: JSON.stringify({ events: [] })
    });
    assert.equal(response.status, 403);
  } finally { await new Promise(resolve => authServer.close(resolve)); }
});


test("FORTRESS resolver validates live session and explicit principal-to-tenant mapping", async () => {
  let requested;
  const resolver = createFortressResolver({
    identityUrl: "https://identity.example.test/api/fortress/session",
    identityMap: [{ principal_id: "p-1", tenant_id: "tenant-1", entity_id: "entity-1", platform_id: "field", role: "field_rep" }],
    fetchImpl: async (url, options) => {
      requested = { url, options };
      return new Response(JSON.stringify({ valid: true, principal: { id: "p-1", tenantId: "tenant-1", role: "OWNER" } }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  const actor = await resolver({ headers: { cookie: "__Host-izakhono_session=opaque-session" } });
  assert.equal(actor.id, "p-1");
  assert.equal(actor.role, "field_rep");
  assert.deepEqual(actor.scopes, [{ entity_id: "entity-1", platform_id: "field" }]);
  assert.equal(requested.url, "https://identity.example.test/api/fortress/session");
  assert.equal(requested.options.headers.cookie, "__Host-izakhono_session=opaque-session");
  assert.equal("authorization" in requested.options.headers, false);
});

test("FORTRESS resolver rejects tenant mismatch and invalid sessions", async () => {
  const resolver = createFortressResolver({
    identityUrl: "https://identity.example.test/api/fortress/session",
    identityMap: [{ principal_id: "p-1", tenant_id: "tenant-1", entity_id: "entity-1", platform_id: "field", role: "manager" }],
    fetchImpl: async () => new Response(JSON.stringify({ valid: true, principal: { id: "p-1", tenantId: "other-tenant" } }), { status: 200 })
  });
  assert.equal(await resolver({ headers: { cookie: "__Host-izakhono_session=session" } }), null);
  const invalid = createFortressResolver({
    identityUrl: "https://identity.example.test/api/fortress/session",
    identityMap: [{ principal_id: "p-1", tenant_id: "tenant-1", entity_id: "entity-1", platform_id: "field", role: "manager" }],
    fetchImpl: async () => new Response(JSON.stringify({ valid: false }), { status: 401 })
  });
  assert.equal(await invalid({ headers: { cookie: "__Host-izakhono_session=session" } }), null);
});


test("FIELD session endpoint returns only the authenticated mapped scope", async () => {
  const sessionServer = createFieldServer({ dataFile: path.join(tempDir, "session-events.json"), staff: [], identityResolver: async () => ({
    id: "principal-session", tenant_id: "tenant-session", role: "manager", auth_source: "fortress",
    scopes: [{ entity_id: "entity-session", platform_id: "field-session" }]
  }) });
  await new Promise(resolve => sessionServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + sessionServer.address().port + "/api/field/session", {
      headers: { cookie: "__Host-izakhono_session=session" }
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      authenticated: true, principalId: "principal-session", tenantId: "tenant-session",
      role: "manager", entityId: "entity-session", platformId: "field-session", authSource: "FORTRESS"
    });
  } finally { await new Promise(resolve => sessionServer.close(resolve)); }
});
