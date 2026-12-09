import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleIklRoute } from "./ikhokha.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const APP_ID = "test-app-id";
const SECRET = "test-app-secret";
const ADMIN = "test-admin-key";
const PUBLIC_URL = "https://dealmaker.example.test";
const now = () => new Date().toISOString();
const escapePayload = s => s.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("'", "\\'").replaceAll("\u0000", "\\0");
async function signature(payload) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(escapePayload(payload)));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function makeDb() {
  const links = new Map();
  return {
    links,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes("FROM dm_invoices")) return null;
              if (sql.includes("WHERE external_transaction_id=? AND paylink_id=?")) return [...links.values()].find(x => x.external_transaction_id === args[0] && x.paylink_id === args[1]) || null;
              if (sql.includes("WHERE id=?")) return links.get(args[0]) || null;
              return null;
            },
            async all() { return { results: [...links.values()] }; },
            async run() {
              if (sql.startsWith("INSERT INTO dm_payment_links")) {
                const [id, invoice_id, reference, purpose, description, amount_zar, external_transaction_id, created_at] = args;
                links.set(id, { id, invoice_id, reference, purpose, description, amount_zar, currency: "ZAR", external_transaction_id, status: "REQUESTING", created_at });
              } else if (sql.includes("SET paylink_id=?")) {
                const [paylink_id, paylink_url, id] = args; Object.assign(links.get(id), { paylink_id, paylink_url, status: "LINK_CREATED" });
              } else if (sql.includes("SET status=?,callback_received_at=?")) {
                const [status, callback_received_at, callback_payload_json, id] = args; Object.assign(links.get(id), { status, callback_received_at, callback_payload_json });
              } else if (sql.includes("SET provider_status='PAID'")) {
                const [provider_amount_cents, provider_verified_at, id] = args; Object.assign(links.get(id), { provider_status: "PAID", provider_amount_cents, provider_verified_at });
              } else if (sql.includes("SET provider_status=?")) {
                const [provider_status, provider_amount_cents, provider_verified_at, id] = args; Object.assign(links.get(id), { provider_status, provider_amount_cents, provider_verified_at });
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}
const envFor = DB => ({ DB, DEALMAKER_ADMIN_KEY: ADMIN, IKHOKHA_APP_ID: APP_ID, IKHOKHA_APP_SECRET: SECRET, DEALMAKER_PUBLIC_URL: PUBLIC_URL });
const request = (path, method = "GET", body, admin = true, headers = {}) => new Request(PUBLIC_URL + path, {
  method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(admin ? { "x-dealmaker-admin-key": ADMIN } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined
});

test("creates a unique signed iKhokha payment link and verifies provider PAID status", async () => {
  const DB = makeDb();
  const env = envFor(DB);
  const originalFetch = globalThis.fetch;
  const apiCalls = [];
  globalThis.fetch = async (url, init) => {
    apiCalls.push({ url: String(url), init });
    if (String(url).endsWith("/public-api/v1/api/payment")) {
      const body = JSON.parse(init.body);
      assert.equal(body.entityID, APP_ID);
      assert.equal(body.amount, 125000);
      assert.equal(init.headers["IK-APPID"], APP_ID);
      assert.equal(init.headers["IK-SIGN"], await signature(new URL(url).pathname + init.body));
      return new Response(JSON.stringify({ responseCode: "00", paylinkID: "paylink-123", paylinkUrl: "https://securepay.ikhokha.red/paylink-123", externalTransactionID: body.externalTransactionID }), { status: 200 });
    }
    if (String(url).endsWith("/public-api/v1/api/getStatus/paylink-123")) {
      assert.equal(init.headers["IK-APPID"], APP_ID);
      assert.equal(init.headers["IK-SIGN"], await signature("/public-api/v1/api/getStatus/paylink-123"));
      return new Response(JSON.stringify({ paylinkID: "paylink-123", status: "PAID", amount: 125000 }), { status: 200 });
    }
    throw new Error("Unexpected iKhokha URL: " + url);
  };
  try {
    const created = await handleIklRoute(request("/api/admin/payment-links", "POST", { amount_zar: 1250, reference: "DEAL-001-COMMISSION", description: "Commission for deal 001", purpose: "COMMISSION" }), new URL(PUBLIC_URL + "/api/admin/payment-links"), env);
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.status, "LINK_CREATED");
    assert.equal(createdBody.payment_url, "https://securepay.ikhokha.red/paylink-123");
    const row = [...DB.links.values()][0];
    assert.ok(row.external_transaction_id);
    assert.equal(row.status, "LINK_CREATED");

    const callbackBody = { paylinkID: "paylink-123", status: "SUCCESS", externalTransactionID: row.external_transaction_id, responseCode: "00" };
    const callbackPath = "/api/ikhokha/callback";
    const goodSig = await signature(callbackPath + JSON.stringify(callbackBody));
    const bad = await handleIklRoute(request(callbackPath, "POST", callbackBody, false, { "ik-appid": APP_ID, "ik-sign": "invalid" }), new URL(PUBLIC_URL + callbackPath), env);
    assert.equal(bad.status, 403);
    const callback = await handleIklRoute(request(callbackPath, "POST", callbackBody, false, { "ik-appid": APP_ID, "ik-sign": goodSig }), new URL(PUBLIC_URL + callbackPath), env);
    assert.equal(callback.status, 200);
    assert.equal(row.status, "PAYMENT_REPORTED");

    const verified = await handleIklRoute(request("/api/admin/payment-links/" + row.id + "/verify", "POST"), new URL(PUBLIC_URL + "/api/admin/payment-links/" + row.id + "/verify"), env);
    assert.equal(verified.status, 200);
    const verifiedBody = await verified.json();
    assert.equal(verifiedBody.verified, true);
    assert.equal(row.provider_status, "PAID");
    assert.equal(row.provider_amount_cents, 125000);
    assert.equal(apiCalls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a payment callback with an invalid signature", async () => {
  const DB = makeDb();
  const env = envFor(DB);
  const path = "/api/ikhokha/callback";
  const result = await handleIklRoute(request(path, "POST", { paylinkID: "missing", status: "SUCCESS", externalTransactionID: "missing", responseCode: "00" }, false, { "ik-appid": APP_ID, "ik-sign": "bad" }), new URL(PUBLIC_URL + path), env);
  assert.equal(result.status, 403);
});

test("does not verify a provider status whose amount differs from the requested amount", async () => {
  const DB = makeDb();
  const env = envFor(DB);
  const id = "link-test";
  DB.links.set(id, { id, status: "PAYMENT_REPORTED", paylink_id: "paylink-123", amount_zar: 1250, external_transaction_id: "EXT-1" });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ paylinkID: "paylink-123", status: "PAID", amount: 125001 }), { status: 200 });
  try {
    const path = "/api/admin/payment-links/" + id + "/verify";
    const result = await handleIklRoute(request(path, "POST"), new URL(PUBLIC_URL + path), env);
    assert.equal(result.status, 409);
    assert.equal(DB.links.get(id).provider_status, "MISMATCH");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
