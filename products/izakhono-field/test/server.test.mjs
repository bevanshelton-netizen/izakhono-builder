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
  assert.equal(noAuth.status, 401);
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

test("manager territories are stored and isolated by entity and platform", async () => {
  const managerHash = crypto.createHash("sha256").update("territory-manager-token").digest("hex");
  const territoryFile = path.join(tempDir, "territories.json");
  const manager = createFieldServer({ dataFile: territoryFile, staff: [
    { id: "manager-a", role: "manager", token_sha256: managerHash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] },
    { id: "manager-b", role: "manager", token_sha256: crypto.createHash("sha256").update("territory-manager-b").digest("hex"), scopes: [{ entity_id: "entity-b", platform_id: "platform-a" }] }
  ] });
  await new Promise(resolve => manager.listen(0, "127.0.0.1", resolve));
  try {
    const root = "http://127.0.0.1:" + manager.address().port + "/api/field/territories";
    const h = { authorization: "Bearer territory-manager-token", "content-type": "application/json", "x-entity-id": "entity-a", "x-platform-id": "platform-a" };
    const polygon = [[27.9,-26.3],[28.1,-26.3],[28.1,-26.1],[27.9,-26.1]];
    const created = await fetch(root, { method: "POST", headers: h, body: JSON.stringify({ name: "Johannesburg West", repId: "rep-01", polygon, startLocation: { latitude: -26.2, longitude: 28.0 } }) });
    assert.equal(created.status, 201);
    const { territory } = await created.json();
    assert.equal(territory.repId, "rep-01");
    assert.equal(territory.polygon.length, 4);
    const listed = await fetch(root, { headers: h });
    assert.equal((await listed.json()).territories.length, 1);
    const duplicate = await fetch(root, { method: "POST", headers: h, body: JSON.stringify({ name: "Johannesburg West", repId: "rep-02", polygon }) });
    assert.equal(duplicate.status, 409);
    const invalid = await fetch(root, { method: "POST", headers: h, body: JSON.stringify({ name: "Bad polygon", repId: "rep-02", polygon: [[1,2],[999,2],[1,3]] }) });
    assert.equal(invalid.status, 400);
    const crossTenant = await fetch(root, { headers: { ...h, "x-entity-id": "entity-b", authorization: "Bearer territory-manager-b" } });
    assert.equal((await crossTenant.json()).territories.length, 0);
    const removed = await fetch(root + "/" + territory.id, { method: "DELETE", headers: h });
    assert.equal(removed.status, 200);
    assert.equal((await (await fetch(root, { headers: h })).json()).territories.length, 0);
  } finally { await new Promise(resolve => manager.close(resolve)); }
});

test("field representatives cannot read or mutate manager territories", async () => {
  const rootServer = createFieldServer({ dataFile: path.join(tempDir, "rep-territories.json"), staff: [
    { id: "rep-territory", role: "field_rep", token_sha256: hash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }
  ] });
  await new Promise(resolve => rootServer.listen(0, "127.0.0.1", resolve));
  try {
    const root = "http://127.0.0.1:" + rootServer.address().port + "/api/field/territories";
    const response = await fetch(root, { headers });
    assert.equal(response.status, 403);
  } finally { await new Promise(resolve => rootServer.close(resolve)); }
});

test("FORTRESS browser login keeps tokens in secure HttpOnly cookies and logout revokes refresh token", async () => {
  const calls = [];
  const accessToken = "header." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url") + ".signature";
  const authServer = createFieldServer({
    dataFile: path.join(tempDir, "browser-auth-events.json"),
    staff: [],
    identityResolver: async () => null,
    fortressAuthApiUrl: "https://fortress.example.test",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/api/v1/auth/login")) return new Response(JSON.stringify({
        access_token: accessToken, refresh_token: "refresh-secret",
        refresh_token_expires_at: new Date(Date.now() + 86400000).toISOString(), token_type: "bearer"
      }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ revoked: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await new Promise(resolve => authServer.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + authServer.address().port;
    const originHeaders = { origin: "https://field.example.test", "x-forwarded-host": "field.example.test", "x-forwarded-proto": "https", "content-type": "application/json" };
    const login = await fetch(url + "/api/fortress/login", {
      method: "POST", headers: originHeaders,
      body: JSON.stringify({ email: "rep@example.test", password: "not-logged" })
    });
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { authenticated: true });
    const cookies = login.headers.getSetCookie();
    assert.equal(cookies.length, 3);
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_session=") && value.includes("HttpOnly") && value.includes("Secure")), true);
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_refresh=") && value.includes("HttpOnly")), true);
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_csrf=") && !value.includes("HttpOnly")), true);
    assert.equal(JSON.stringify(await Promise.resolve({})).includes(accessToken), false);

    const csrf = cookies.find(value => value.startsWith("__Host-izakhono_csrf=")).split(";")[0].split("=")[1];
    const logout = await fetch(url + "/api/fortress/logout", {
      method: "POST", headers: { ...originHeaders, cookie: "__Host-izakhono_refresh=refresh-secret; __Host-izakhono_csrf=" + csrf, "x-csrf-token": csrf }
    });
    assert.equal(logout.status, 200);
    assert.equal((await logout.json()).upstreamRevoked, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://fortress.example.test/api/v1/auth/login");
    assert.deepEqual(JSON.parse(calls[1].options.body), { refresh_token: "refresh-secret" });
  } finally { await new Promise(resolve => authServer.close(resolve)); }
});

test("FORTRESS browser login rejects cross-origin requests and missing adapter configuration", async () => {
  const noAdapter = createFieldServer({ dataFile: path.join(tempDir, "no-auth-adapter.json"), staff: [], identityResolver: async () => null });
  await new Promise(resolve => noAdapter.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + noAdapter.address().port + "/api/fortress/login";
    const crossOrigin = await fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://attacker.example", host: "127.0.0.1:" + noAdapter.address().port }, body: JSON.stringify({ email: "x@y.test", password: "secret" }) });
    assert.equal(crossOrigin.status, 403);
    const notConfigured = await fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://127.0.0.1:" + noAdapter.address().port, "x-forwarded-proto": "https" }, body: JSON.stringify({ email: "x@y.test", password: "secret" }) });
    assert.equal(notConfigured.status, 503);
  } finally { await new Promise(resolve => noAdapter.close(resolve)); }
});

test("expired FORTRESS session rotates credentials and returns a renewed FIELD session", async () => {
  const oldValue = "old-session-value";
  const nextValue = "next-session-value";
  const newAccess = "header." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url") + ".signature";
  const calls = [];
  const authServer = createFieldServer({
    dataFile: path.join(tempDir, "refresh-auth-events.json"),
    staff: [],
    fortressAuthApiUrl: "https://fortress.example.test",
    identityResolver: async req => {
      if ((req.headers.cookie || "").includes(encodeURIComponent(newAccess))) return { id: "principal-rotated", role: "manager", tenant_id: "tenant-rotated", auth_source: "fortress", scopes: [{ entity_id: "entity-rotated", platform_id: "field-rotated" }] };
      return null;
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({
        access_token: newAccess, refresh_token: nextValue,
        refresh_token_expires_at: new Date(Date.now() + 86400000).toISOString()
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await new Promise(resolve => authServer.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + authServer.address().port + "/api/field/session";
    const response = await fetch(url, { headers: { cookie: "__Host-izakhono_session=expired; __Host-izakhono_refresh=" + oldValue + "; __Host-izakhono_csrf=csrf-keep" } });
    assert.equal(response.status, 200);
    const session = await response.json();
    assert.equal(session.authSource, "FORTRESS");
    assert.equal(session.entityId, "entity-rotated");
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_session=") && value.includes(encodeURIComponent(newAccess))), true);
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_refresh=") && value.includes(nextValue)), true);
    assert.equal(cookies.some(value => value.startsWith("__Host-izakhono_csrf=csrf-keep")), true);
    assert.equal(calls[0].url, "https://fortress.example.test/api/v1/auth/refresh");
    assert.deepEqual(JSON.parse(calls[0].options.body), { refresh_token: oldValue });
  } finally { await new Promise(resolve => authServer.close(resolve)); }
});


test("FORTRESS login proxies credentials and sets protected browser cookies without returning tokens", async () => {
  const loginServer = createFieldServer({
    dataFile: path.join(tempDir, "login-events.json"),
    fortressAuthApiUrl: "https://fortress.example.test",
    identityResolver: async () => null,
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://fortress.example.test/api/v1/auth/login");
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), { email: "rep@example.test", password: "secret", mfa_code: "123456" });
      return new Response(JSON.stringify({
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        refresh_token_expires_at: new Date(Date.now() + 3600000).toISOString()
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await new Promise(resolve => loginServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + loginServer.address().port + "/api/fortress/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://field.example.test",
        "x-forwarded-host": "field.example.test",
        "x-forwarded-proto": "https"
      },
      body: JSON.stringify({ email: "rep@example.test", password: "secret", mfa_code: "123456" })
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body, { authenticated: true });
    const cookies = response.headers.get("set-cookie") || "";
    assert.match(cookies, /__Host-izakhono_session=access-token-value/);
    assert.match(cookies, /__Host-izakhono_refresh=refresh-token-value/);
    assert.match(cookies, /HttpOnly/);
    assert.match(cookies, /Secure/);
    assert.match(cookies, /SameSite=Strict/);
    assert.equal(JSON.stringify(body).includes("access-token-value"), false);
  } finally { await new Promise(resolve => loginServer.close(resolve)); }
});

test("FIELD refresh rotates FORTRESS cookies server-side before returning session scope", async () => {
  let refreshCalls = 0;
  const refreshServer = createFieldServer({
    dataFile: path.join(tempDir, "refresh-events.json"),
    fortressAuthApiUrl: "https://fortress.example.test",
    identityResolver: async req => req.headers.cookie?.includes("__Host-izakhono_session=new-access")
      ? { id: "p-refresh", tenant_id: "tenant-refresh", role: "field_rep", auth_source: "fortress",
          scopes: [{ entity_id: "entity-refresh", platform_id: "field" }] }
      : null,
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://fortress.example.test/api/v1/auth/refresh");
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), { refresh_token: "old-refresh" });
      refreshCalls++;
      return new Response(JSON.stringify({
        access_token: "new-access",
        refresh_token: "new-refresh",
        refresh_token_expires_at: new Date(Date.now() + 3600000).toISOString()
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await new Promise(resolve => refreshServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch("http://127.0.0.1:" + refreshServer.address().port + "/api/field/session", {
      headers: { cookie: "__Host-izakhono_refresh=old-refresh; __Host-izakhono_csrf=csrf-refresh" }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.authenticated, true);
    assert.equal(body.entityId, "entity-refresh");
    assert.equal(refreshCalls, 1);
    const cookies = response.headers.get("set-cookie") || "";
    assert.match(cookies, /__Host-izakhono_session=new-access/);
    assert.match(cookies, /__Host-izakhono_refresh=new-refresh/);
    assert.match(cookies, /__Host-izakhono_csrf=csrf-refresh/);
  } finally { await new Promise(resolve => refreshServer.close(resolve)); }
});


test("manager product catalogue is tenant-scoped, validates money and exposes only active products", async () => {
  const managerToken = "field-manager-catalogue-token";
  const managerHash = crypto.createHash("sha256").update(managerToken).digest("hex");
  const managerServer = createFieldServer({
    dataFile: path.join(tempDir, "catalogue-events.json"),
    staff: [{ id: "manager-01", role: "manager", token_sha256: managerHash,
      scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }]
  });
  await new Promise(resolve => managerServer.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + managerServer.address().port + "/api/field/products";
    const managerHeaders = {
      authorization: "Bearer " + managerToken,
      "content-type": "application/json",
      "x-entity-id": "entity-a",
      "x-platform-id": "platform-a"
    };
    const invalid = await fetch(url, { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ sku: "SKU-1", name: "Widget", priceMinor: 12.5, stockOnHand: 10 }) });
    assert.equal(invalid.status, 400);
    const created = await fetch(url, { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ sku: "SKU-1", name: "Widget", priceMinor: 1250, currency: "ZAR", stockOnHand: 10 }) });
    assert.equal(created.status, 201);
    const product = (await created.json()).product;
    assert.equal(product.priceMinor, 1250);
    assert.equal(product.stockOnHand, 10);
    assert.equal(product.source, "manager-maintained");
    const duplicate = await fetch(url, { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ sku: "sku-1", name: "Duplicate", priceMinor: 100 }) });
    assert.equal(duplicate.status, 409);
    const listing = await fetch(url, { headers: managerHeaders });
    assert.equal(listing.status, 200);
    const result = await listing.json();
    assert.equal(result.products.length, 1);
    assert.equal(result.products[0].sku, "SKU-1");
    assert.match(result.note, /no live ERP or warehouse connection/);
    const otherTenant = await fetch(url, { headers: { ...managerHeaders, "x-entity-id": "entity-other" } });
    assert.equal(otherTenant.status, 403);
  } finally { await new Promise(resolve => managerServer.close(resolve)); }
});

test("field representative can read active catalogue but cannot create products", async () => {
  const managerToken = "field-manager-seed-catalogue-token";
  const repToken = "field-rep-read-catalogue-token";
  const managerHash = crypto.createHash("sha256").update(managerToken).digest("hex");
  const repHash = crypto.createHash("sha256").update(repToken).digest("hex");
  const managerServer = createFieldServer({
    dataFile: path.join(tempDir, "catalogue-read-events.json"),
    staff: [
      { id: "manager-02", role: "manager", token_sha256: managerHash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] },
      { id: "rep-02", role: "field_rep", token_sha256: repHash, scopes: [{ entity_id: "entity-a", platform_id: "platform-a" }] }
    ]
  });
  await new Promise(resolve => managerServer.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + managerServer.address().port + "/api/field/products";
    const managerHeaders = { authorization: "Bearer " + managerToken, "content-type": "application/json", "x-entity-id": "entity-a", "x-platform-id": "platform-a" };
    await fetch(url, { method: "POST", headers: managerHeaders, body: JSON.stringify({ sku: "FIELD-100", name: "Sample product", priceMinor: 999 }) });
    const repHeaders = { ...managerHeaders, authorization: "Bearer " + repToken };
    const read = await fetch(url, { headers: repHeaders });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).products.length, 1);
    const write = await fetch(url, { method: "POST", headers: repHeaders, body: JSON.stringify({ sku: "FIELD-101", name: "Not allowed", priceMinor: 100 }) });
    assert.equal(write.status, 403);
  } finally { await new Promise(resolve => managerServer.close(resolve)); }
});


test("FIELD server routes authenticated tenant scope through the shared PostgreSQL store", async () => {
  const token = "postgres-backed-field-token";
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const calls = [];
  const fieldStore = {
    async listProducts(scope) {
      calls.push({ operation: "listProducts", scope });
      return [{ id: "product-1", sku: "P-1", name: "Widget", currency: "ZAR", priceMinor: 2500, stockOnHand: 3 }];
    },
    async syncEvents(scope, events, actorId) {
      calls.push({ operation: "syncEvents", scope, events, actorId });
      return events.map(event => ({ event_id: event.id }));
    }
  };
  const api = createFieldServer({
    dataFile: path.join(tempDir, "postgres-adapter-routing.json"),
    staff: [{
      id: "rep-postgres", role: "field_rep", tenant_id: "fortress-tenant-01",
      token_sha256: tokenHash,
      scopes: [{ entity_id: "entity-01", platform_id: "field" }]
    }],
    fieldStore
  });
  await new Promise(resolve => api.listen(0, "127.0.0.1", resolve));
  try {
    const root = "http://127.0.0.1:" + api.address().port;
    const headers = { authorization: "Bearer " + token, "x-entity-id": "entity-01", "x-platform-id": "field", "content-type": "application/json" };
    const catalogue = await fetch(root + "/api/field/products", { headers });
    assert.equal(catalogue.status, 200);
    assert.equal((await catalogue.json()).products[0].sku, "P-1");
    const sync = await fetch(root + "/api/field/sync", {
      method: "POST", headers,
      body: JSON.stringify({ events: [{ id: "evt-postgres-1", type: "visit.planned", payload: { customerId: "customer-1" } }] })
    });
    assert.equal(sync.status, 200);
    assert.deepEqual((await sync.json()).accepted, ["evt-postgres-1"]);
    assert.equal(calls[0].scope.tenant_id, "fortress-tenant-01");
    assert.equal(calls[0].scope.entity_id, "entity-01");
    assert.equal(calls[0].scope.platform_id, "field");
    assert.equal(calls[1].actorId, "rep-postgres");
  } finally { await new Promise(resolve => api.close(resolve)); }
});


test("malformed or duplicated FORTRESS session cookies fail closed without throwing", async () => {
  let identityCalls = 0;
  const resolver = createFortressResolver({
    identityUrl: "https://fortress.example.test/session",
    identityMap: [{ principal_id: "principal-1", tenant_id: "tenant-1", entity_id: "entity-1", platform_id: "field", role: "field_rep" }],
    fetchImpl: async () => {
      identityCalls++;
      return new Response(JSON.stringify({ valid: true, principal: { id: "principal-1", tenantId: "tenant-1" } }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  const malformed = await resolver({ headers: { cookie: "__Host-izakhono_session=%E0%A4%A" } });
  const duplicated = await resolver({ headers: { cookie: "__Host-izakhono_session=first; __Host-izakhono_session=second" } });
  assert.equal(malformed, null);
  assert.equal(duplicated, null);
  assert.equal(identityCalls, 0);
});
