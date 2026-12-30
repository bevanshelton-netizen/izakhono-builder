import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildAuthoritativeStatusRequest, hmacSha256Hex, majorToMinorUnits, verifyAuthoritativeStatus } from "./helpers.mjs";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function jsStringEscape(value: string): string {
  return value.replace(/[\\\"']/g, "\\$&").replace(/\u0000/g, "\\0");
}

function pathnameFromRequest(req: Request): string {
  return new URL(req.url).pathname;
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers });
  }

  try {
    const appId = (Deno.env.get("IKHOKHA_APP_ID") || "").trim();
    const appSecret = (Deno.env.get("IKHOKHA_APP_SECRET") || "").trim();
    if (!appId || !appSecret) {
      return new Response(JSON.stringify({ ok: false, error: "ikhokha_credentials_not_configured" }), { status: 503, headers });
    }

    const suppliedAppId = (req.headers.get("ik-appid") || "").trim();
    const suppliedSignature = (req.headers.get("ik-sign") || "").trim().toLowerCase();
    if (!safeEqual(suppliedAppId, appId)) {
      return new Response(JSON.stringify({ ok: false, error: "invalid_app_id" }), { status: 401, headers });
    }

    const raw = await req.text();
    if (!raw || raw.length > 65536) throw new Error("invalid_webhook_body");

    const body = JSON.parse(raw) as Record<string, unknown>;
    const bodyForSigning = { ...body };
    delete bodyForSigning.text;
    const normalizedBody = JSON.stringify(bodyForSigning);
    const signingPayload = jsStringEscape(pathnameFromRequest(req) + normalizedBody);
    const expectedSignature = await hmacSha256Hex(appSecret, signingPayload);

    if (!safeEqual(suppliedSignature, expectedSignature)) {
      return new Response(JSON.stringify({ ok: false, error: "invalid_webhook_signature" }), { status: 401, headers });
    }

    const paylinkId = String(body.paylinkID || "").trim();
    const externalTransactionId = String(body.externalTransactionID || "").trim();
    const paymentStatus = String(body.status || "").trim().toUpperCase();
    const responseCode = String(body.responseCode || "").trim();
    if (!paylinkId || !externalTransactionId || !["SUCCESS", "FAILURE"].includes(paymentStatus)) {
      throw new Error("ikhokha_webhook_fields_invalid");
    }

    const eventId = `ikhokha:${paylinkId}:${paymentStatus}:${externalTransactionId}`;
    const eventType = paymentStatus === "SUCCESS" ? "payment.success" : "payment.failure";
    const payloadHash = await hmacSha256Hex(appSecret, raw);

    const sb = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: accepted, error: verifyError } = await sb.rpc("pay_verify_provider_event", {
      p_provider: "ikhokha",
      p_external_event_id: eventId,
      p_signature_verified: true,
      p_payload_hash: payloadHash,
      p_event_type: eventType,
      p_payment_id: paylinkId,
      p_payload: body,
    });
    if (verifyError) throw verifyError;
    if (accepted?.accepted !== true) {
      return new Response(JSON.stringify({ ok: false, status: "rejected", reason: accepted?.reason || "event_not_accepted" }), { status: 409, headers });
    }

    const eventRecordId = String(accepted?.event_id || "");
    if (!eventRecordId) throw new Error("provider_event_id_missing");

    // A signed webhook is only a notification. It is not proof of the paid
    // amount. Resolve the immutable link intent and original transaction first.
    const { data: intent, error: intentError } = await sb
      .from("pay_ikhokha_payment_link_intents")
      .select("id,transaction_id,provider_connection_id,external_transaction_id,amount_minor,currency,paylink_id")
      .eq("paylink_id", paylinkId)
      .eq("external_transaction_id", externalTransactionId)
      .maybeSingle();
    if (intentError) throw intentError;
    if (!intent) {
      return new Response(JSON.stringify({ ok: false, status: "manual_review", reason: "payment_link_intent_not_found", event_id: eventRecordId, fulfilment_released: false }), { status: 409, headers });
    }

    const { data: transaction, error: transactionError } = await sb
      .from("pay_payment_transactions")
      .select("id,external_reference,amount,currency,status,provider_requested,provider_connection_id,provider_payment_id")
      .eq("id", intent.transaction_id)
      .maybeSingle();
    if (transactionError) throw transactionError;
    if (!transaction) {
      return new Response(JSON.stringify({ ok: false, status: "manual_review", reason: "payment_transaction_not_found", event_id: eventRecordId, fulfilment_released: false }), { status: 409, headers });
    }

    if (
      transaction.provider_requested !== "ikhokha" ||
      transaction.external_reference !== externalTransactionId ||
      transaction.currency?.toUpperCase() !== "ZAR" ||
      intent.currency?.toUpperCase() !== "ZAR" ||
      intent.paylink_id !== paylinkId ||
      transaction.provider_connection_id !== intent.provider_connection_id ||
      majorToMinorUnits(transaction.amount) !== String(intent.amount_minor) ||
      (transaction.provider_payment_id && transaction.provider_payment_id !== paylinkId) ||
      !["created", "pending", "succeeded", "failed"].includes(transaction.status)
    ) {
      return new Response(JSON.stringify({ ok: false, status: "manual_review", reason: "immutable_payment_intent_mismatch", event_id: eventRecordId, fulfilment_released: false }), { status: 409, headers });
    }

    const statusRequest = await buildAuthoritativeStatusRequest(externalTransactionId, appId, appSecret);
    let statusResponse: Response;
    try {
      statusResponse = await fetch(statusRequest.url, {
        method: "GET",
        headers: statusRequest.headers,
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      return new Response(JSON.stringify({ ok: false, status: "awaiting_authoritative_reconciliation", retry_recommended: true, reason: "provider_status_lookup_unavailable", event_id: eventRecordId, fulfilment_released: false }), { status: 503, headers });
    }
    if (!statusResponse.ok) {
      return new Response(JSON.stringify({ ok: false, status: "awaiting_authoritative_reconciliation", retry_recommended: true, reason: "provider_status_lookup_rejected", provider_http_status: statusResponse.status, event_id: eventRecordId, fulfilment_released: false }), { status: 503, headers });
    }

    let statusPayload: unknown;
    try {
      statusPayload = await statusResponse.json();
    } catch {
      return new Response(JSON.stringify({ ok: false, status: "awaiting_authoritative_reconciliation", retry_recommended: true, reason: "provider_status_response_invalid", event_id: eventRecordId, fulfilment_released: false }), { status: 503, headers });
    }
    const statusRecords = Array.isArray(statusPayload) ? statusPayload : [statusPayload];
    if (statusRecords.length !== 1 || !statusRecords[0] || typeof statusRecords[0] !== "object") {
      return new Response(JSON.stringify({ ok: false, status: "manual_review", reason: "provider_status_response_ambiguous", event_id: eventRecordId, fulfilment_released: false }), { status: 409, headers });
    }
    const authoritative = verifyAuthoritativeStatus(
      statusRecords[0],
      { paylinkId, amountMinor: String(intent.amount_minor), currency: String(intent.currency) },
    );
    if (!authoritative.ok) {
      return new Response(JSON.stringify({
        ok: false,
        status: authoritative.retryable ? "awaiting_authoritative_reconciliation" : "manual_review",
        retry_recommended: authoritative.retryable === true,
        reason: authoritative.reason,
        event_id: eventRecordId,
        fulfilment_released: false,
      }), { status: authoritative.retryable ? 202 : 409, headers });
    }

    // Only the authoritative provider status can update the payment record.
    // Settlement fees are reconciled separately from the provider settlement
    // report; this status endpoint does not provide a verified fee amount.
    const { data: processed, error: processError } = await sb.rpc("pay_process_verified_provider_event", {
      p_event_id: eventRecordId,
      p_external_reference: externalTransactionId,
      p_provider_status: authoritative.status,
      p_provider_payment_id: paylinkId,
      p_response_code: responseCode,
    });
    if (processError) throw processError;
    if (!["processed", "already_processed"].includes(String(processed?.status || ""))) {
      return new Response(JSON.stringify({ ok: false, status: processed?.status || "manual_review", reason: processed?.reason || "authoritative_event_not_processed", event_id: eventRecordId, fulfilment_released: false }), { status: 409, headers });
    }

    return new Response(JSON.stringify({
      ok: true,
      provider: "ikhokha",
      status: processed.status,
      event_id: eventRecordId,
      transaction_id: processed.transaction_id || null,
      payment_status: processed.payment_status || authoritative.status,
      activation: processed.activation || { status: "not_applicable" },
      webhook_status: paymentStatus,
      authoritative_status: authoritative.status,
      response_code: responseCode,
      settlement_reconciliation: "pending_provider_settlement_statement",
      fulfilment_released: false,
    }), { status: 200, headers });
  } catch (error) {
    return new Response(JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : "webhook_processing_failed",
    }), { status: 400, headers });
  }
});