import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  benefitIdempotencyKey,
  constantTimeEqual,
  isUuid,
  verifyBenefitTransaction,
} from "./helpers.mjs";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers });
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const authorization = req.headers.get("authorization") || "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: "internal_service_not_configured" }), { status: 503, headers });
  }
  if (!constantTimeEqual(bearer, serviceKey)) {
    return new Response(JSON.stringify({ ok: false, error: "internal_service_only" }), { status: 403, headers });
  }

  try {
    const body = await req.json();
    const event = body?.event ?? body;
    if (event?.type !== "payment.succeeded") {
      return new Response(JSON.stringify({
        ok: true,
        service: "IZAKHONO PAY Benefits Engine",
        mode: "controlled_pilot",
        eligibility_signal: "not_eligible",
        money_movement: false,
      }), { status: 200, headers });
    }

    const paymentReference = String(event.payment_id ?? event.payment_reference ?? "").trim();
    const customerId = String(event.customer_id ?? "").trim();
    if (!paymentReference || !isUuid(customerId)) {
      return new Response(JSON.stringify({ ok: false, error: "verified_payment_reference_and_customer_required" }), { status: 400, headers });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) {
      return new Response(JSON.stringify({ ok: false, error: "benefits_service_unavailable" }), { status: 503, headers });
    }
    const db = createClient(supabaseUrl, serviceKey);

    let transaction: Record<string, unknown> | null = null;
    const fields = "id,external_reference,merchant_account_id,amount,currency,status,provider_requested,provider_payment_id";
    const byReference = await db.from("pay_payment_transactions")
      .select(fields).eq("external_reference", paymentReference).maybeSingle();
    if (byReference.error) throw byReference.error;
    transaction = byReference.data;
    if (!transaction) {
      const byProviderId = await db.from("pay_payment_transactions")
        .select(fields).eq("provider_payment_id", paymentReference).maybeSingle();
      if (byProviderId.error) throw byProviderId.error;
      transaction = byProviderId.data;
    }
    if (!transaction) {
      return new Response(JSON.stringify({ ok: false, error: "payment_transaction_not_found" }), { status: 404, headers });
    }

    const validation = verifyBenefitTransaction(transaction, event);
    if (!validation.ok) {
      return new Response(JSON.stringify({ ok: false, error: validation.reason, money_movement: false }), { status: 409, headers });
    }

    const idempotencyKey = benefitIdempotencyKey(String(transaction.id));
    const { data, error } = await db.rpc("pay_evaluate_benefit", {
      p_payment_reference: String(transaction.external_reference),
      p_customer_id: customerId,
      p_merchant_id: String(transaction.merchant_account_id),
      p_amount: transaction.amount,
      p_currency: String(transaction.currency),
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw error;

    return new Response(JSON.stringify({
      ok: true,
      service: "IZAKHONO PAY Benefits Engine",
      mode: "controlled_pilot",
      payment_reference: transaction.external_reference,
      benefit_result: data,
      money_movement: false,
    }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "benefits_processing_failed" }), { status: 400, headers });
  }
});
