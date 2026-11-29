import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "https://pay.izakhono.africa",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function token(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return "izk_tok_" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const requestId = crypto.randomUUID();
  try {
    const authorization = req.headers.get("authorization") || "";
    const apiKey = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!apiKey) return json({ error: "merchant_api_key_required", request_id: requestId }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "vault_unavailable", request_id: requestId }, 503);
    const db = createClient(supabaseUrl, serviceKey);

    const { data: merchantId, error: authError } = await db.rpc(
      "pay_authenticate_merchant_api_key", { p_api_key: apiKey }
    );
    if (authError || !merchantId) return json({ error: "invalid_merchant_api_key", request_id: requestId }, 401);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "invalid_request_body", request_id: requestId }, 400);
    }

    const forbidden = ["pan", "card_number", "number", "cvv", "cvc", "security_code", "track_data"];
    if (forbidden.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      return json({ error: "raw_card_data_not_accepted", request_id: requestId }, 400);
    }

    if (body.merchant_id && String(body.merchant_id) !== String(merchantId)) {
      return json({ error: "merchant_scope_mismatch", request_id: requestId }, 403);
    }

    const action = String(body.action || "");
    const customerRef = typeof body.customer_ref === "string" ? body.customer_ref.trim() : "";
    if (!customerRef || customerRef.length > 160) {
      return json({ error: "valid_customer_ref_required", request_id: requestId }, 400);
    }

    if (action === "tokenize_provider_reference") {
      const provider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "";
      const providerRef = typeof body.provider_payment_method_ref === "string"
        ? body.provider_payment_method_ref.trim() : "";
      const consentRef = typeof body.consent_reference === "string" ? body.consent_reference.trim() : "";
      if (!provider || !providerRef || providerRef.length > 512) {
        return json({ error: "provider_reference_required", request_id: requestId }, 400);
      }
      if (!consentRef || consentRef.length > 200) {
        return json({ error: "customer_consent_reference_required", request_id: requestId }, 400);
      }
      const last4 = body.last4 == null ? null : String(body.last4);
      if (last4 !== null && !/^\d{4}$/.test(last4)) {
        return json({ error: "invalid_last4", request_id: requestId }, 400);
      }

      const { data, error } = await db.from("pay_vault_payment_methods").insert({
        merchant_id: merchantId,
        customer_ref: customerRef,
        token_id: token(),
        provider,
        provider_payment_method_ref: providerRef,
        brand: typeof body.brand === "string" ? body.brand.slice(0, 40) : null,
        last4,
        expiry_month: body.expiry_month == null ? null : Number(body.expiry_month),
        expiry_year: body.expiry_year == null ? null : Number(body.expiry_year),
        consent_reference: consentRef,
      }).select("id, token_id, customer_ref, provider, brand, last4, expiry_month, expiry_year, status, created_at").single();

      if (error || !data) return json({ error: "vault_write_failed", request_id: requestId }, 500);

      const { error: auditError } = await db.from("pay_vault_audit_events").insert({
        merchant_id: merchantId, actor_ref: customerRef, event_type: "token_created",
        payment_method_id: data.id, request_id: requestId, outcome: "success",
        metadata: { provider },
      });
      if (auditError) {
        await db.from("pay_vault_payment_methods").delete().eq("id", data.id).eq("merchant_id", merchantId);
        return json({ error: "vault_audit_write_failed", request_id: requestId }, 500);
      }
      return json({ token: data.token_id, payment_method: data, request_id: requestId }, 201);
    }

    if (action === "get_payment_method" || action === "revoke") {
      const tokenId = typeof body.token === "string" ? body.token.trim() : "";
      if (!tokenId.startsWith("izk_tok_")) return json({ error: "valid_token_required", request_id: requestId }, 400);

      if (action === "get_payment_method") {
        const { data, error } = await db.from("pay_vault_payment_methods")
          .select("id, token_id, customer_ref, provider, brand, last4, expiry_month, expiry_year, status, created_at, updated_at")
          .eq("merchant_id", merchantId).eq("customer_ref", customerRef)
          .eq("token_id", tokenId).maybeSingle();
        if (error) return json({ error: "vault_read_failed", request_id: requestId }, 500);
        if (!data) return json({ error: "not_found", request_id: requestId }, 404);
        return json({ payment_method: data, request_id: requestId });
      }

      const { data, error } = await db.from("pay_vault_payment_methods")
        .update({ status: "revoked", updated_at: new Date().toISOString() })
        .eq("merchant_id", merchantId).eq("customer_ref", customerRef)
        .eq("token_id", tokenId)
        .select("id, token_id, status").maybeSingle();
      if (error) return json({ error: "vault_update_failed", request_id: requestId }, 500);
      if (!data) return json({ error: "not_found", request_id: requestId }, 404);
      const { error: auditError } = await db.from("pay_vault_audit_events").insert({
        merchant_id: merchantId, actor_ref: customerRef, event_type: "token_revoked",
        payment_method_id: data.id, request_id: requestId, outcome: "success",
      });
      if (auditError) return json({ error: "vault_audit_write_failed", request_id: requestId }, 500);
      return json({ payment_method: data, request_id: requestId });
    }

    return json({ error: "unsupported_action", request_id: requestId }, 400);
  } catch {
    return json({ error: "invalid_request", request_id: requestId }, 400);
  }
});