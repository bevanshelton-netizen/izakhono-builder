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
