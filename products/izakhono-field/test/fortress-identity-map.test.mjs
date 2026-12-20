import assert from "node:assert/strict";
import { test } from "node:test";
import { createFortressResolver } from "../src/server.mjs";

const principal = { id: "principal-ambiguous", tenantId: "tenant-ambiguous" };
const identityUrl = "https://fortress.example.test/session";
const fetchImpl = async () => new Response(JSON.stringify({ valid: true, principal }), {
  status: 200,
  headers: { "content-type": "application/json" }
});

test("FORTRESS resolver fails closed when a principal and tenant have multiple FIELD mappings", async () => {
  const resolver = createFortressResolver({
    identityUrl,
    identityMap: [
      { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-a", platform_id: "field", role: "field_rep" },
      { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-b", platform_id: "field", role: "manager" }
    ],
    fetchImpl
  });

  const actor = await resolver({ headers: { cookie: "__Host-izakhono_session=valid-session" } });
  assert.equal(actor, null);
});

test("FORTRESS resolver accepts exactly one explicit principal-to-tenant mapping", async () => {
  const resolver = createFortressResolver({
    identityUrl,
    identityMap: [
      { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-a", platform_id: "field", role: "field_rep" }
    ],
    fetchImpl
  });

  const actor = await resolver({ headers: { cookie: "__Host-izakhono_session=valid-session" } });
  assert.equal(actor.id, principal.id);
  assert.equal(actor.tenant_id, principal.tenantId);
  assert.deepEqual(actor.scopes, [{ entity_id: "entity-a", platform_id: "field" }]);
});


test("FORTRESS identity map rejects null and non-object entries at configuration time", () => {
  for (const identityMap of [[null], ["not-an-object"], [42]]) {
    assert.throws(() => createFortressResolver({ identityUrl, identityMap, fetchImpl }));
  }
});

test("FORTRESS identity map requires every mapping field to be a non-empty string", () => {
  const invalidMappings = [
    { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-a", platform_id: "field" },
    { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-a", platform_id: "field", role: "" },
    { principal_id: principal.id, tenant_id: principal.tenantId, entity_id: 7, platform_id: "field", role: "field_rep" }
  ];
  for (const identityMap of invalidMappings) {
    assert.throws(() => createFortressResolver({ identityUrl, identityMap, fetchImpl }));
  }
});

test("FORTRESS identity map rejects wildcard entity or platform scopes", () => {
  for (const identityMap of [
    [{ principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "*", platform_id: "field", role: "field_rep" }],
    [{ principal_id: principal.id, tenant_id: principal.tenantId, entity_id: "entity-a", platform_id: "*", role: "field_rep" }]
  ]) {
    assert.throws(() => createFortressResolver({ identityUrl, identityMap, fetchImpl }));
  }
});

test("FORTRESS identity map rejects roles outside the FIELD permission model", () => {
  const identityMap = [{
    principal_id: principal.id, tenant_id: principal.tenantId,
    entity_id: "entity-a", platform_id: "field", role: "superuser"
  }];
  assert.throws(() => createFortressResolver({ identityUrl, identityMap, fetchImpl }));
});

test("FORTRESS resolver rejects malformed principal identifiers from the identity provider", async () => {
  const resolver = createFortressResolver({
    identityUrl,
    identityMap: [{
      principal_id: principal.id, tenant_id: principal.tenantId,
      entity_id: "entity-a", platform_id: "field", role: "field_rep"
    }],
    fetchImpl: async () => new Response(JSON.stringify({
      valid: true, principal: { id: 42, tenantId: principal.tenantId }
    }), { status: 200 })
  });
  assert.equal(await resolver({ headers: { cookie: "__Host-izakhono_session=valid-session" } }), null);
});
