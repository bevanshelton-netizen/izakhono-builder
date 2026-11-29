import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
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

    const paylinkId = String(body.paylinkID || "");
    const externalTransactionId = String(body.externalTransactionID || "");
    const paymentStatus = String(body.status || "").toUpperCase();
    const responseCode = String(body.responseCode || "");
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

    return new Response(JSON.stringify({
      ok: true,
      provider: "ikhokha",
      status: accepted?.processing?.status || "awaiting_authoritative_reconciliation",
      event_id: accepted.event_id,
      external_transaction_id: externalTransactionId,
      payment_status: paymentStatus,
      response_code: responseCode,
      fulfilment_released: false,
    }), { status: 202, headers });
  } catch (error) {
    return new Response(JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : "webhook_processing_failed",
    }), { status: 400, headers });
  }
});