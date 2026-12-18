import test from "node:test";
import assert from "node:assert/strict";
import { createPostgrestFieldStore } from "../src/postgrest-store.mjs";

const scope = { tenant_id: "fortress-tenant-01", entity_id: "entity-01", platform_id: "field" };

test("PostgREST FIELD store scopes reads to tenant, entity and platform", async () => {
  const calls = [];
  const store = createPostgrestFieldStore({
    url: "https://database.example.test",
    serviceRoleKey: "server-only-key",
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return new Response(JSON.stringify([{ id: "p1", sku: "A-1", name: "Widget", currency: "ZAR", price_minor: 1250, stock_on_hand: 4, active: true, source: "manager-maintained", created_by: "manager", created_at: "2026-12-17T00:00:00Z" }]), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  const products = await store.listProducts(scope);
  assert.equal(products.length, 1);
  assert.equal(products[0].priceMinor, 1250);
  assert.equal(calls[0].url.pathname, "/rest/v1/field_products");
  assert.equal(calls[0].url.searchParams.get("tenant_id"), 'eq.\"fortress-tenant-01\"');
  assert.equal(calls[0].url.searchParams.get("entity_id"), 'eq.\"entity-01\"');
  assert.equal(calls[0].url.searchParams.get("platform_id"), 'eq.\"field\"');
  assert.equal(calls[0].options.headers.authorization, "Bearer server-only-key");
});

test("FIELD event sync uses database uniqueness for idempotency", async () => {
  let request;
  const store = createPostgrestFieldStore({
    url: "https://database.example.test",
    serviceRoleKey: "server-only-key",
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify([{ event_id: "evt-1" }]), { status: 201, headers: { "content-type": "application/json" } });
    }
  });
  const inserted = await store.syncEvents(scope, [{ id: "evt-1", type: "visit.planned", payload: { customerId: "c1" } }], "rep-1");
  assert.deepEqual(inserted, [{ event_id: "evt-1" }]);
  assert.equal(request.url.searchParams.get("on_conflict"), "tenant_id,entity_id,platform_id,event_id");
  assert.match(request.options.headers.prefer, /resolution=ignore-duplicates/);
  const row = JSON.parse(request.options.body)[0];
  assert.equal(row.tenant_id, scope.tenant_id);
  assert.equal(row.actor_id, "rep-1");
  assert.equal(row.event_type, "visit.planned");
});

test("FIELD durable store fails closed without complete database credentials or tenant scope", async () => {
  assert.throws(() => createPostgrestFieldStore({ url: "https://db.example.test" }), /SUPABASE_SERVICE_ROLE_KEY/);
  const store = createPostgrestFieldStore({ url: "https://db.example.test", serviceRoleKey: "key", fetchImpl: async () => new Response("[]") });
  await assert.rejects(() => store.listEvents({ entity_id: "entity", platform_id: "field" }), /tenant, entity and platform scope/);
});

test("territory deletion is constrained by the full tenant scope", async () => {
  let called;
  const store = createPostgrestFieldStore({
    url: "https://database.example.test",
    serviceRoleKey: "server-only-key",
    fetchImpl: async (url, options) => {
      called = { url: new URL(url), options };
      return new Response(JSON.stringify([{ id: "t1" }]), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  assert.equal(await store.deleteTerritory(scope, "t1"), true);
  assert.equal(called.url.searchParams.get("tenant_id"), 'eq.\"fortress-tenant-01\"');
  assert.equal(called.url.searchParams.get("entity_id"), 'eq.\"entity-01\"');
  assert.equal(called.url.searchParams.get("platform_id"), 'eq.\"field\"');
  assert.equal(called.url.searchParams.get("id"), 'eq.\"t1\"');
});


test("PostgREST filter values remain exact scalars when identifiers contain reserved syntax", async () => {
  let requested;
  const unusualScope = {
    tenant_id: 'tenant,with(paren)"quote"\\tail',
    entity_id: 'entity,one',
    platform_id: 'field(v2)'
  };
  const store = createPostgrestFieldStore({
    url: "https://database.example.test",
    serviceRoleKey: "server-only-key",
    fetchImpl: async url => {
      requested = new URL(url);
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await store.listEvents(unusualScope);
  assert.equal(requested.searchParams.get("tenant_id"), String.raw`eq."tenant,with(paren)\"quote\"\\tail"`);
  assert.equal(requested.searchParams.get("entity_id"), 'eq."entity,one"');
  assert.equal(requested.searchParams.get("platform_id"), 'eq."field(v2)"');
});
