import assert from "node:assert/strict";
import { createOwnerResolver } from "./supabase/functions/izakhono-one-api/_shared/owner-auth.mjs";

const token = "a".repeat(32) + "." + "b".repeat(32) + "." + "c".repeat(32);
const identity = { id: "user-1", email: "owner@example.test", email_confirmed_at: "2026-12-01T00:00:00Z" };
const account = { id: "account-1", business_name: "IZAKHONO", owner_email: "owner@example.test", status: "active", plan: "owner" };

function harness({ linked = [], matches = [account], insertError = null, authResponse = { ok: true, body: identity } } = {}) {
  const calls = [];
  let links = [...linked];
  const db = async (path, method = "GET", body) => {
    calls.push({ path, method, body });
    if (path.startsWith("iz_core_vf_one_links?")) return links;
    if (path === "iz_core_vf_one_links" && method === "POST") {
      if (insertError) throw insertError;
      links.push(body);
      return [body];
    }
    if (path.startsWith("vf_one_accounts?select=id,")) return matches;
    if (path.startsWith("vf_one_accounts?select=*")) return [account];
    throw new Error("Unexpected database query: " + path);
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    assert.equal(url, "https://project.example/auth/v1/user");
    assert.equal(options.headers.authorization, "Bearer " + token);
    return {
      ok: authResponse.ok,
      json: async () => authResponse.body
    };
  };
  return { resolver: createOwnerResolver({ base: "https://project.example/", secret: "public-server-test-key", db, fetchImpl }), calls, get links(){return links;} };
}

{
  const h = harness({ linked: [{ one_account_id: account.id }] });
  const result = await h.resolver.resolve(token);
  assert.equal(result.a.id, account.id);
  assert.equal(result.user.id, identity.id);
  assert.equal(h.calls.filter(x => x.method === "POST").length, 0);
}
{
  const h = harness();
  const result = await h.resolver.resolve(token);
  assert.equal(result.a.id, account.id);
  assert.deepEqual(h.links, [{ user_id: identity.id, one_account_id: account.id }]);
}
{
  const h = harness({ authResponse: { ok: false, body: {} } });
  await assert.rejects(() => h.resolver.resolve(token), /owner_authentication_required/);
}
{
  const h = harness({ authResponse: { ok: true, body: { ...identity, email_confirmed_at: null } } });
  await assert.rejects(() => h.resolver.resolve(token), /owner_email_verification_required/);
}
{
  const h = harness({ matches: [] });
  await assert.rejects(() => h.resolver.resolve(token), /owner_account_link_not_found_or_ambiguous/);
}
{
  const h = harness({ matches: [account, { ...account, id: "account-2" }] });
  await assert.rejects(() => h.resolver.resolve(token), /owner_account_link_not_found_or_ambiguous/);
}
{
  const h = harness({ insertError: new Error("unique conflict") });
  await assert.rejects(() => h.resolver.resolve(token), /owner_account_link_failed/);
}
{
  const h = harness();
  await assert.rejects(() => h.resolver.resolve("not-a-jwt"), /owner_authentication_required/);
}
console.log("IZAKHONO ONE owner authentication tests: PASS");
