import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createOwnerResolver } from "./supabase/functions/izakhono-one-api/_shared/owner-auth.mjs";

const token = "a".repeat(32) + "." + "b".repeat(32) + "." + "c".repeat(32);
const legacyToken = "existing-one-owner-token-for-test";
const legacyHash = createHash("sha256").update(legacyToken).digest("hex");
const identity = { id: "user-1", email: "owner@example.test", email_confirmed_at: "2026-12-01T00:00:00Z" };
const account = { id: "account-1", business_name: "IZAKHONO", owner_email: "owner@example.test", status: "active", plan: "owner", access_token_hash: legacyHash };

function harness({ linked = [], insertError = null, authResponse = { ok: true, body: identity } } = {}) {
  const calls = [];
  let links = [...linked];
  const db = async (path, method = "GET", body) => {
    calls.push({ path, method, body });
    if (path.startsWith("iz_core_vf_one_links?")) return links;
    if (path === "rpc/iz_one_owner_recover" && method === "POST") {
      if (insertError) throw insertError;
      links.push({ user_id: body.p_user_id, one_account_id: body.p_one_account_id });
      account.access_token_hash = body.p_new_hash;
      return { ok: true, one_account_id: body.p_one_account_id, owner_token_rotated: true };
    }
    if (path.includes("access_token_hash=eq.")) return [account];
    if (path.includes("id=eq.")) return [account];
    throw new Error("Unexpected database query: " + path);
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    assert.equal(url, "https://project.example/auth/v1/user");
    assert.equal(options.headers.authorization, "Bearer " + token);
    return { ok: authResponse.ok, json: async () => authResponse.body };
  };
  return {
    resolver: createOwnerResolver({ base: "https://project.example/", secret: "server-test-key", db, fetchImpl }),
    calls,
    get links(){ return links; }
  };
}

{
  const h = harness({ linked: [{ one_account_id: account.id }] });
  const result = await h.resolver.resolve(token);
  assert.equal(result.a.id, account.id);
  assert.equal(result.user.id, identity.id);
  assert.equal(result.h, legacyHash);
  assert.equal(h.calls.filter(x => x.method === "POST").length, 0);
}
{
  const h = harness();
  await assert.rejects(() => h.resolver.resolve(token), /owner_account_link_requires_existing_owner_credential/);
  assert.equal(h.links.length, 0);
}
{
  const h = harness();
  const result = await h.resolver.resolve(token, legacyToken);
  assert.equal(result.a.id, account.id);
  assert.notEqual(result.h, legacyHash, "first link rotates the legacy token hash");
  assert.equal(account.access_token_hash, result.h);
  assert.deepEqual(h.links, [{ user_id: identity.id, one_account_id: account.id }]);
  const recovery = h.calls.find(x => x.path === "rpc/iz_one_owner_recover");
  assert.equal(recovery.body.p_expected_hash, legacyHash);
  assert.equal(recovery.body.p_new_hash, result.h);
}
{
  const h = harness({ authResponse: { ok: false, body: {} } });
  await assert.rejects(() => h.resolver.resolve(token, legacyToken), /owner_authentication_required/);
}
{
  const h = harness({ authResponse: { ok: true, body: { ...identity, email_confirmed_at: null } } });
  await assert.rejects(() => h.resolver.resolve(token, legacyToken), /owner_email_verification_required/);
}
{
  const h = harness({ authResponse: { ok: true, body: { ...identity, email: "someone-else@example.test" } } });
  await assert.rejects(() => h.resolver.resolve(token, legacyToken), /owner_credential_email_mismatch/);
}
{
  const h = harness({ insertError: new Error("unique conflict") });
  await assert.rejects(() => h.resolver.resolve(token, legacyToken), /owner_account_recovery_failed/);
}
{
  const h = harness();
  await assert.rejects(() => h.resolver.resolve("not-a-jwt", legacyToken), /owner_authentication_required/);
}

{
  const h = harness({ linked: [{ one_account_id: account.id }], authResponse: { ok: true, body: { ...identity, email: "different@example.test" } } });
  await assert.rejects(() => h.resolver.resolve(token), /owner_account_identity_mismatch/);
  assert.equal(h.calls.filter(x => x.path === "rpc/iz_one_owner_recover").length, 0,
    "a pre-linked account with a different verified email must never trigger recovery");
}
{
  const h = harness({ authResponse: { ok: true, body: null } });
  await assert.rejects(() => h.resolver.resolve(token), /owner_email_verification_required/);
}
{
  const h = harness();
  h.resolver = createOwnerResolver({
    base: "https://project.example/",
    secret: "server-test-key",
    db: async () => { throw new Error("database unavailable"); },
    fetchImpl: async () => ({ ok: true, json: async () => identity })
  });
  await assert.rejects(() => h.resolver.resolve(token), /database unavailable/);
}
{
  const h = harness();
  h.resolver = createOwnerResolver({
    base: "https://project.example/",
    secret: "server-test-key",
    db: async () => [],
    fetchImpl: async () => { throw new Error("auth service unavailable"); }
  });
  await assert.rejects(() => h.resolver.resolve(token), /auth service unavailable/);
}

console.log("IZAKHONO ONE owner authentication tests: PASS");
