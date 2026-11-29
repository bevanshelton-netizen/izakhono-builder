import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const APP_ORIGIN = "https://pay.izakhono.africa";
const API_PATH = "/public-api/v1/api/payment";
const API_URL = "https://api.ikhokha.com" + API_PATH;
const cors = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function jsStringEscape(value: string): string {
  return value.replace(/[\\\"']/g, "\\$&").replace(/\u0000/g, "\\0");
}
async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const requestId = crypto.randomUUID();
  try {
    const authorization = req.headers.get("authorization") || "";
    const apiKey = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!apiKey) return json({ ok: false, error: "merchant_api_key_required", request_id: requestId }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const appId = (Deno.env.get("IKHOKHA_APP_ID") || "").trim();
    const appSecret = (Deno.env.get("IKHOKHA_APP_SECRET") || "").trim();
    if (!supabaseUrl || !serviceKey || !appId || !appSecret) {
      return json({ ok: false, error: "ikhokha_configuration_incomplete", request_id: requestId, money_movement: false }, 503);
    }

    const db = createClient(supabaseUrl, serviceKey);
    const { data: merchantId, error: authError } = await db.rpc(
      "pay_authenticate_merchant_api_key", { p_api_key: apiKey }
    );
    if (authError || !merchantId) return json({ ok: false, error: "invalid_merchant_api_key", request_id: requestId }, 401);

    const body = await req.json().catch(() => null);
    const transactionId = typeof body?.transaction_id === "string" ? body.transaction_id : "";
    if (!isUuid(transactionId)) {
      return json({ ok: false, error: "valid_transaction_id_required", request_id: requestId }, 400);
    }
    const forbidden = ["pan", "card_number", "number", "cvv", "cvc", "security_code", "track_data"];
    if (body && forbidden.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      return json({ ok: false, error: "raw_card_data_not_accepted", request_id: requestId }, 400);
    }

    const { data: transaction, error: txError } = await db.from("pay_payment_transactions")
      .select("id, merchant_account_id, provider_requested, currency, amount")
      .eq("id", transactionId).maybeSingle();
    if (txError || !transaction) return json({ ok: false, error: "transaction_not_found", request_id: requestId }, 404);
    if (String(transaction.merchant_account_id) !== String(merchantId)) {
      return json({ ok: false, error: "merchant_scope_mismatch", request_id: requestId }, 403);
    }
    if (transaction.provider_requested !== "ikhokha" || String(transaction.currency).toUpperCase() !== "ZAR") {
      return json({ ok: false, error: "transaction_not_eligible_for_ikhokha", request_id: requestId }, 409);
    }

    const { data: activation, error: activationError } = await db.from("pay_live_activation_control")
      .select("live_enabled,gate_decision").eq("provider", "ikhokha")
      .order("changed_at", { ascending: false }).limit(1).maybeSingle();
    if (activationError) return json({ ok: false, error: "activation_gate_unavailable", request_id: requestId }, 503);
    const liveEnvEnabled = Deno.env.get("IKHOKHA_LIVE_CHECKOUT_ENABLED") === "true";
    if (!liveEnvEnabled || activation?.live_enabled !== true || activation?.gate_decision !== "GO") {
      return json({
        ok: false, error: "ikhokha_live_activation_gate_closed",
        reason: "The provider connection, required evidence and production gate must be verified before an external live payment link can be created.",
        request_id: requestId, money_movement: false,
      }, 409);
    }

    const { data: prepared, error: prepareError } = await db.rpc(
      "pay_ikhokha_prepare_payment_link", { p_transaction_id: transactionId }
    );
    if (prepareError || !prepared?.intent_id) {
      return json({ ok: false, error: "payment_intent_not_ready", reason: prepareError?.message || "intent_unavailable", request_id: requestId }, 409);
    }
    const { data: claim, error: claimError } = await db.rpc(
      "pay_ikhokha_claim_payment_link", { p_intent_id: prepared.intent_id }
    );
    if (claimError) return json({ ok: false, error: "payment_link_claim_failed", request_id: requestId }, 503);
    if (claim?.claimed !== true) {
      return json({ ok: false, error: "payment_link_not_claimable", state: claim?.state || "unknown", request_id: requestId }, 409);
    }

    const callbackUrl = supabaseUrl + "/functions/v1/izakhono-pay-ikhokha-webhook";
    const requestBody = JSON.stringify({
      entityID: appId,
      amount: Number(claim.amount_minor),
      currency: claim.currency,
      requesterUrl: APP_ORIGIN,
      mode: "live",
      description: "IZAKHONO PAY payment " + claim.external_transaction_id,
      externalTransactionID: claim.external_transaction_id,
      urls: {
        callbackUrl,
        successPageUrl: APP_ORIGIN + "/?payment=success",
        failurePageUrl: APP_ORIGIN + "/?payment=failed",
        cancelUrl: APP_ORIGIN + "/?payment=cancelled",
      },
    });
    const signature = await hmacHex(appSecret, jsStringEscape(API_PATH + requestBody));

    let providerResponse: Response;
    try {
      providerResponse = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json", "IK-APPID": appId, "IK-SIGN": signature },
        body: requestBody,
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      await db.rpc("pay_ikhokha_mark_link_manual_review", {
        p_intent_id: claim.intent_id, p_failure_code: "provider_request_outcome_unknown",
      });
      return json({ ok: false, error: "provider_outcome_unknown_manual_review", request_id: requestId, money_movement: false }, 202);
    }

    const responseText = await providerResponse.text();
    let result: Record<string, unknown>;
    try { result = JSON.parse(responseText); } catch {
      await db.rpc("pay_ikhokha_mark_link_manual_review", {
        p_intent_id: claim.intent_id, p_failure_code: "provider_response_not_json",
      });
      return json({ ok: false, error: "provider_response_invalid_manual_review", request_id: requestId, money_movement: false }, 202);
    }

    const responseCode = String(result.responseCode ?? "");
    const paylinkId = String(result.paylinkID ?? "");
    const paylinkUrl = String(result.paylinkUrl ?? "");
    const echoedReference = String(result.externalTransactionID ?? "");
    const safeLink = /^https:\/\/securepay\.ikhokha\.red\/[A-Za-z0-9_-]+$/.test(paylinkUrl);
    if (!providerResponse.ok || responseCode !== "00" || !paylinkId || !safeLink ||
        echoedReference !== claim.external_transaction_id) {
      await db.rpc("pay_ikhokha_mark_link_manual_review", {
        p_intent_id: claim.intent_id, p_failure_code: "provider_link_response_mismatch",
      });
      return json({ ok: false, error: "provider_link_response_rejected_manual_review", request_id: requestId, money_movement: false }, 202);
    }

    const { data: finalized, error: finalizeError } = await db.rpc("pay_ikhokha_finalize_payment_link", {
      p_intent_id: claim.intent_id, p_paylink_id: paylinkId, p_paylink_url: paylinkUrl,
      p_response_code: responseCode, p_request_payload_hash: await sha256(requestBody),
    });
    if (finalizeError || finalized?.state !== "created") {
      await db.rpc("pay_ikhokha_mark_link_manual_review", {
        p_intent_id: claim.intent_id, p_failure_code: "link_persistence_failed",
      });
      return json({ ok: false, error: "link_persistence_failed_manual_review", request_id: requestId, money_movement: false }, 202);
    }

    return json({
      ok: true, provider: "ikhokha", status: "payment_link_created",
      transaction_id: transactionId, paylink_id: paylinkId, paylink_url: paylinkUrl,
      intent_id: finalized.intent_id, amount_minor: claim.amount_minor,
      currency: claim.currency, request_id: requestId, fulfilment_released: false,
    }, 201);
  } catch {
    return json({ ok: false, error: "request_failed", request_id: requestId, money_movement: false }, 400);
  }
});