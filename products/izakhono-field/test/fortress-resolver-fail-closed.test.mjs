import assert from "node:assert/strict";
import { test } from "node:test";
import { createFortressResolver } from "../src/server.mjs";

const request = { headers: { cookie: "__Host-izakhono_session=valid-session" } };
const options = {
  identityUrl: "https://fortress.example.test/session",
  identityMap: [{
    principal_id: "principal-1",
    tenant_id: "tenant-1",
    entity_id: "entity-1",
    platform_id: "field",
    role: "field_rep"
  }]
};

test("FORTRESS resolver fails closed when the identity provider request rejects", async () => {
  const resolver = createFortressResolver({
    ...options,
    fetchImpl: async () => { throw new Error("identity provider unavailable"); }
  });

  await assert.doesNotReject(async () => {
    assert.equal(await resolver(request), null);
  });
});

test("FORTRESS resolver fails closed when the identity provider returns invalid JSON", async () => {
  const resolver = createFortressResolver({
    ...options,
    fetchImpl: async () => new Response("not-json", { status: 200 })
  });

  await assert.doesNotReject(async () => {
    assert.equal(await resolver(request), null);
  });
});

test("FORTRESS resolver fails closed on non-success identity responses", async () => {
  const resolver = createFortressResolver({
    ...options,
    fetchImpl: async () => new Response("unavailable", { status: 503 })
  });

  assert.equal(await resolver(request), null);
});
