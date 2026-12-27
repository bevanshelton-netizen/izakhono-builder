import test from "node:test";
import assert from "node:assert/strict";
import { getSupabaseConfig, parseJsonBody, verifyOwnerRequest } from "./auth.mjs";

const accessToken = "a".repeat(32) + "." + "b".repeat(32) + "." + "c".repeat(32);
const owner = {
  user_id: "user-1",
  email: "owner@example.test",
  business_name: "IZAKHONO",
  plan: "owner",
  status: "active",
  access_token_hash: "must-not-escape"
};

test("uses the existing IZAKHONO ONE Supabase auth authority", () => {
  const config = getSupabaseConfig({});
  assert.equal(config.url, "https://yfawrenhudjomhnglfhq.supabase.co");
  assert.ok(config.publishableKey.startsWith("sb_publishable_"));
});

test("rejects a missing or malformed bearer token before network access", async () => {
  let called = false;
  const result = await verifyOwnerRequest({ authorization: "Bearer not-a-jwt", fetchImpl: async () => { called = true; } });
  assert.equal(result.status, 401);
  assert.equal(result.code, "owner_authentication_required");
  assert.equal(called, false);
});

test("validates the session through the existing owner-session API and returns only safe owner fields", async () => {
  let request;
  const result = await verifyOwnerRequest({
    authorization: "Bearer " + accessToken,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ ok: true, owner }) };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.owner.email, owner.email);
  assert.equal("access_token_hash" in result.owner, false);
  assert.equal(request.url, "https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api");
  assert.equal(request.options.cache, "no-store");
  assert.equal(request.options.headers.authorization, "Bearer " + accessToken);
  assert.deepEqual(JSON.parse(request.options.body), { action: "owner_session" });
});

test("passes an existing owner claim only to the protected owner-session operation", async () => {
  let sent;
  const result = await verifyOwnerRequest({
    authorization: "Bearer " + accessToken,
    claimToken: "one-time-legacy-owner-proof",
    fetchImpl: async (_url, options) => {
      sent = JSON.parse(options.body);
      return { ok: true, json: async () => ({ ok: true, owner }) };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(sent.claim_token, "one-time-legacy-owner-proof");
});

test("maps a missing existing-account claim to HTTP 409 without leaking upstream text", async () => {
  const result = await verifyOwnerRequest({
    authorization: "Bearer " + accessToken,
    fetchImpl: async () => ({
      ok: false,
      json: async () => ({ error: "owner_account_link_requires_existing_owner_credential", details: "secret detail" })
    })
  });
  assert.equal(result.status, 409);
  assert.equal(result.code, "owner_account_link_required");
  assert.equal("details" in result, false);
});

test("maps unverified or mismatched identities to HTTP 403", async () => {
  const result = await verifyOwnerRequest({
    authorization: "Bearer " + accessToken,
    fetchImpl: async () => ({ ok: false, json: async () => ({ error: "owner_email_verification_required" }) })
  });
  assert.equal(result.status, 403);
  assert.equal(result.code, "owner_identity_not_authorized");
});

test("fails closed on upstream/network failure", async () => {
  const result = await verifyOwnerRequest({
    authorization: "Bearer " + accessToken,
    fetchImpl: async () => { throw new Error("sensitive network detail"); }
  });
  assert.equal(result.status, 503);
  assert.equal(result.code, "owner_identity_service_unavailable");
});

test("rejects malformed and oversized JSON bodies", () => {
  assert.equal(parseJsonBody("{", 10).code, "invalid_json");
  assert.equal(parseJsonBody("x".repeat(20), 10).status, 413);
  assert.equal(parseJsonBody([], 10).code, "invalid_json");
  assert.equal(parseJsonBody({ claim_token: "x" }, 100).ok, true);
});
