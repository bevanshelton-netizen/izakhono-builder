import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityResolver } from "../identity-provider.mjs";

const identity = {
  ok: true,
  userId: "11111111-1111-4111-8111-111111111111",
  subject: "issuer|account-123",
  role: "operator"
};

test("identity resolution fails closed when no provider is configured", async () => {
  const resolver = createIdentityResolver();
  assert.deepEqual(await resolver.resolve({}), {
    ok: false, status: 503, reason: "identity-provider-not-configured"
  });
});

test("identity resolver maps only a verified, UUID-backed principal", async () => {
  const resolver = createIdentityResolver({ verifyRequest: async request => {
    assert.equal(request.marker, "request");
    return identity;
  }});
  const result = await resolver.resolve({ marker: "request" });
  assert.deepEqual(result, {
    ok: true,
    principal: {
      userId: identity.userId,
      subject: identity.subject,
      role: identity.role
    }
  });
  assert.equal("tenantIds" in result.principal, false);
  assert.equal("projectIds" in result.principal, false);
});

test("identity resolver rejects unverified, malformed, and over-privileged results", async () => {
  for (const invalid of [
    { ok: false },
    { ...identity, userId: "not-a-uuid" },
    { ...identity, subject: "" },
    { ...identity, role: "superuser" },
    { ...identity, subject: "bad\\u0000subject" }
  ]) {
    const resolver = createIdentityResolver({ verifyRequest: async () => invalid });
    assert.equal((await resolver.resolve({})).ok, false);
  }
});

test("identity resolver converts adapter exceptions into generic denial", async () => {
  const resolver = createIdentityResolver({ verifyRequest: async () => { throw new Error("secret detail"); } });
  assert.deepEqual(await resolver.resolve({}), {
    ok: false, status: 401, reason: "identity-verification-failed"
  });
});

test("identity resolver rejects invalid adapter configuration", () => {
  assert.throws(() => createIdentityResolver({ verifyRequest: "not-a-function" }), TypeError);
});
