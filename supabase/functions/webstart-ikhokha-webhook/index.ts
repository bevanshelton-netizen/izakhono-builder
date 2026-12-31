import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  canonicalizeWebhookPayload,
  verifyProviderPaymentStatus,
  addUtcMonthClamped,
} from "./payment-verification.mjs";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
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
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}
async function sign(path, body = "") {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(IK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(jsEscape(path + body)),
  );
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
  const result = await response.json();
  return result;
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
      return json({ ok: false, error: "payment_configuration_unavailable" }, 503);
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
    if (!external || !paylinkId || !/^[A-Za-z0-9_-]+$/.test(paylinkId)) {
      return json({ ok: false, error: "payment_identifiers_missing_or_invalid" }, 400);
    }

    const rows = await database(
      "orders?external_transaction_id=eq." + encodeURIComponent(external) +
      "&select=id,owner_id,site_id,package,once_off_cents,monthly_cents,currency,provider,status,billing_type,subscription_id,external_transaction_id,paylink_id,paid_at" +
      "&limit=1",
    );
    const order = Array.isArray(rows) ? rows[0] : null;
    if (!order) return json({ ok: false, error: "order_not_found" }, 404);
    if (
      order.external_transaction_id !== external ||
      order.paylink_id !== paylinkId ||
      order.provider !== "ikhokha" ||
      String(order.currency || "").toUpperCase() !== "ZAR"
    ) {
      return json({ ok: false, error: "payment_order_mismatch", fulfilment_released: false }, 409);
    }
    if (order.status === "paid") return json({ ok: true, verified: true, already_paid: true });

    const safePayload = JSON.parse(canonicalBody);
    if (callbackStatus !== "SUCCESS" || responseCode !== "00") {
      await database("orders?id=eq." + encodeURIComponent(order.id), "PATCH", {
        status: "manual_review",
        payment_response_code: responseCode,
        payment_payload: safePayload,
      });
      return json({ ok: true, verified: false, status: "manual_review", fulfilment_released: false });
    }

    const expectedAmount = Number(order.once_off_cents || 0) + Number(order.monthly_cents || 0);
    if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) {
      return json({ ok: false, error: "order_amount_invalid", fulfilment_released: false }, 409);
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
    const verification = verifyProviderPaymentStatus(providerResult, {
      paylinkId,
      amountMinor: expectedAmount,
    });
    if (!verification.ok) {
      if (verification.reason === "provider_payment_not_paid") {
        return json({
          ok: false,
          error: verification.reason,
          retry_recommended: true,
          fulfilment_released: false,
        }, 503);
      }
      await database("orders?id=eq." + encodeURIComponent(order.id), "PATCH", {
        status: "manual_review",
        payment_response_code: responseCode,
        payment_payload: safePayload,
      });
      return json({
        ok: false,
        error: verification.reason,
        status: "manual_review",
        fulfilment_released: false,
      }, 409);
    }

    const paidAt = order.paid_at ? new Date(order.paid_at) : new Date();
    let subscriptionId = order.subscription_id || null;

    if (order.billing_type === "initial") {
      if (!order.site_id) return json({ ok: false, error: "order_site_missing", fulfilment_released: false }, 409);
      const existingRows = await database(
        "webstart_subscriptions?site_id=eq." + encodeURIComponent(order.site_id) +
        "&select=id,current_period_end,last_paid_order_id&limit=1",
      );
      const existing = Array.isArray(existingRows) ? existingRows[0] : null;
      if (existing?.last_paid_order_id === order.id) {
        subscriptionId = existing.id;
      } else {
        const periodEnd = addUtcMonthClamped(paidAt);
        const subscriptionRows = await database(
          "webstart_subscriptions?on_conflict=site_id",
          "POST",
          {
            owner_id: order.owner_id,
            site_id: order.site_id,
            package: order.package,
            monthly_cents: Number(order.monthly_cents || 0),
            currency: "ZAR",
            status: "active",
            current_period_start: paidAt.toISOString(),
            current_period_end: periodEnd.toISOString(),
            next_due_at: periodEnd.toISOString(),
            last_paid_order_id: order.id,
            updated_at: paidAt.toISOString(),
          },
          "resolution=merge-duplicates,return=representation",
        );
        const subscription = Array.isArray(subscriptionRows) ? subscriptionRows[0] : null;
        if (!subscription?.id) throw new Error("subscription_activation_failed");
        subscriptionId = subscription.id;
      }
    } else if (order.billing_type === "renewal") {
      if (!subscriptionId) return json({ ok: false, error: "renewal_subscription_missing", fulfilment_released: false }, 409);
      const subscriptionRows = await database(
        "webstart_subscriptions?id=eq." + encodeURIComponent(subscriptionId) +
        "&select=id,current_period_end,last_paid_order_id&limit=1",
      );
      const subscription = Array.isArray(subscriptionRows) ? subscriptionRows[0] : null;
      if (!subscription) return json({ ok: false, error: "renewal_subscription_not_found", fulfilment_released: false }, 409);
      if (subscription.last_paid_order_id !== order.id) {
        const now = new Date();
        const currentEnd = subscription.current_period_end ? new Date(subscription.current_period_end) : now;
        const periodStart = currentEnd > now ? currentEnd : now;
        const periodEnd = addUtcMonthClamped(periodStart);
        await database(
          "webstart_subscriptions?id=eq." + encodeURIComponent(subscriptionId),
          "PATCH",
          {
            status: "active",
            current_period_start: periodStart.toISOString(),
            current_period_end: periodEnd.toISOString(),
            next_due_at: periodEnd.toISOString(),
            last_paid_order_id: order.id,
            updated_at: now.toISOString(),
          },
        );
      }
    } else {
      return json({ ok: false, error: "billing_type_invalid", fulfilment_released: false }, 409);
    }

    await database("orders?id=eq." + encodeURIComponent(order.id), "PATCH", {
      status: "paid",
      payment_response_code: responseCode,
      payment_payload: safePayload,
      paid_at: paidAt.toISOString(),
      subscription_id: subscriptionId,
    });
    return json({ ok: true, verified: true, subscription_id: subscriptionId, fulfilment_released: true });
  } catch {
    return json({ ok: false, error: "webhook_processing_failed", fulfilment_released: false }, 500);
  }
});
