import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { canonicalizeWebhookPayload, verifyProviderPaymentStatus } from "./payment-verification.mjs";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = (() => {
  try {
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (secrets.default) return secrets.default;
  } catch {}
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
})();
const IK_APP_ID = (Deno.env.get("IKHOKHA_APP_ID") || "").trim();
const IK_SECRET = (Deno.env.get("IKHOKHA_APP_SECRET") || "").trim();
const API_ROOT = "https://api.ikhokha.com";

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function jsEscape(value) {
  return value.replace(/[\\\"']/g, "\\$&").replace(/\u0000/g, "\\0");
}
function safeEqual(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
async function sign(path, body = "") {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(IK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(jsEscape(path + body)));
  return hex(signature);
}
async function providerStatus(paylinkId) {
  if (!/^[A-Za-z0-9_-]+$/.test(paylinkId)) throw new Error("invalid_paylink_id");
  const path = "/public-api/v1/api/getStatus/" + encodeURIComponent(paylinkId);
  const signature = await sign(path, "");
  const response = await fetch(API_ROOT + path, {
    method: "GET",
    headers: { accept: "application/json", "IK-APPID": IK_APP_ID, "IK-SIGN": signature },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("provider_status_unavailable");
  return await response.json();
}
async function database(path, method = "GET", body, prefer = "return=representation") {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    method,
    headers: {
      apikey: SERVICE,
      authorization: "Bearer " + SERVICE,
      "content-type": "application/json",
      prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let result = null;
  try { result = text ? JSON.parse(text) : null; } catch { result = text; }
  if (!response.ok) throw new Error("database_request_failed_" + response.status);
  return result;
}
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  try {
    if (!SUPABASE_URL || !SERVICE || !IK_APP_ID || !IK_SECRET) {
      return json({ ok: false, error: "payment_backend_not_configured" }, 503);
    }
    const appId = (request.headers.get("ik-appid") || "").trim();
    const suppliedSignature = (request.headers.get("ik-sign") || "").trim().toLowerCase();
    if (!safeEqual(appId, IK_APP_ID) || !/^[a-f0-9]{64}$/.test(suppliedSignature)) {
      return json({ ok: false, error: "invalid_webhook_authentication" }, 401);
    }

    const raw = await request.text();
    if (!raw || raw.length > 65536) return json({ ok: false, error: "invalid_webhook_body" }, 400);
    let payload;
    try { payload = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
    const canonicalBody = canonicalizeWebhookPayload(payload);
    const expectedSignature = (await sign(new URL(request.url).pathname, canonicalBody)).toLowerCase();
    if (!safeEqual(suppliedSignature, expectedSignature)) {
      return json({ ok: false, error: "invalid_webhook_signature" }, 401);
    }

    const external = String(payload.externalTransactionID || "").trim();
    const paylinkId = String(payload.paylinkID || "").trim();
    const callbackStatus = String(payload.status || "").trim().toUpperCase();
    const responseCode = String(payload.responseCode || "").trim();
    if (!external.startsWith("STUDIO-") || !/^[A-Za-z0-9_-]+$/.test(paylinkId)) {
      return json({ ok: false, error: "unknown_or_invalid_transaction" }, 400);
    }

    const rows = await database(
      "allegro_studio_bookings?external_transaction_id=eq." + encodeURIComponent(external) +
      "&select=id,external_transaction_id,paylink_id,amount_cents,currency,status,payment_status,paid_at&limit=1",
    );
    const booking = Array.isArray(rows) ? rows[0] : null;
    if (!booking) return json({ ok: false, error: "booking_not_found" }, 404);
    if (
      booking.external_transaction_id !== external ||
      booking.paylink_id !== paylinkId ||
      String(booking.currency || "").toUpperCase() !== "ZAR"
    ) {
      return json({ ok: false, error: "booking_payment_mismatch", fulfilment_released: false }, 409);
    }
    if (booking.payment_status === "paid") {
      return json({ ok: true, verified: true, already_paid: true });
    }

    const safePayload = JSON.parse(canonicalBody);
    if (callbackStatus !== "SUCCESS" || responseCode !== "00") {
      await database("allegro_studio_bookings?id=eq." + encodeURIComponent(booking.id), "PATCH", {
        status: "manual_review",
        payment_status: "manual_review",
        payment_response_code: responseCode,
        payment_payload: safePayload,
      });
      return json({ ok: true, verified: false, status: "manual_review", fulfilment_released: false });
    }

    const expectedAmount = Number(booking.amount_cents);
    if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) {
      return json({ ok: false, error: "booking_amount_invalid", fulfilment_released: false }, 409);
    }

    let providerResult;
    try {
      providerResult = await providerStatus(paylinkId);
    } catch {
      return json({
        ok: false,
        error: "authoritative_provider_status_unavailable",
        retry_recommended: true,
        fulfilment_released: false,
      }, 503);
    }
    const verification = verifyProviderPaymentStatus(providerResult, { paylinkId, amountMinor: expectedAmount });
    if (!verification.ok) {
      if (verification.reason === "provider_payment_not_paid") {
        return json({ ok: false, error: verification.reason, retry_recommended: true, fulfilment_released: false }, 503);
      }
      await database("allegro_studio_bookings?id=eq." + encodeURIComponent(booking.id), "PATCH", {
        status: "manual_review",
        payment_status: "manual_review",
        payment_response_code: responseCode,
        payment_payload: safePayload,
      });
      return json({ ok: false, error: verification.reason, status: "manual_review", fulfilment_released: false }, 409);
    }

    const paidAt = booking.paid_at || new Date().toISOString();
    const updated = await database("allegro_studio_bookings?id=eq." + encodeURIComponent(booking.id), "PATCH", {
      status: "confirmed",
      payment_status: "paid",
      paid_at: paidAt,
      payment_response_code: responseCode,
      payment_payload: safePayload,
    });
    if (!Array.isArray(updated) || updated.length !== 1) {
      return json({ ok: false, error: "booking_payment_update_not_confirmed", fulfilment_released: false }, 503);
    }
    return json({ ok: true, verified: true, fulfilment_released: true });
  } catch {
    return json({ ok: false, error: "webhook_processing_failed", fulfilment_released: false }, 500);
  }
});
