# IZAKHONO PAY Provider Readiness — 2026-12-20

Read-only review of I-CONNECT and WebStart payment functions plus the I-CONNECT activation-control row. No live payment was attempted and no provider setting or credential was changed.

## I-CONNECT — authoritative live gate

The I-CONNECT Supabase project reports ACTIVE_HEALTHY. Its deployed iKhokha payment-link Edge Function is version 1; its iKhokha webhook is version 3.

The payment-link function requires all of the following before it can create an external live payment link:
1. The requested provider is exactly ikhokha.
2. Currency is ZAR.
3. Environment flag IKHOKHA_LIVE_CHECKOUT_ENABLED is exactly true.
4. The database control row for provider ikhokha has live_enabled=true.
5. The same control row has gate_decision=GO.

A read-only query of public.pay_live_activation_control returned:
- provider: ikhokha
- live_enabled: false
- gate_decision: NO_GO

Therefore I-CONNECT live checkout is explicitly blocked. The payment-link function fails closed until the exact environment and database gates are satisfied.

## Stripe / PayFast / Paystack

Two Stripe-named I-CONNECT functions are still listed as deployed ACTIVE functions, but their source is a retirement stub:
- izakhono-pay-stripe-checkout returns HTTP 410 provider_disabled.
- izakhono-pay-stripe-webhook returns HTTP 410 provider_disabled.
- Both identify ikhokha as the only allowed provider and set money_movement=false.

These are not live Stripe integrations. They were not called, changed or reactivated. No PayFast or Paystack function was activated.

## WebStart checkout route

The separate WebStart izakhono-ikhokha-checkout function is version 22. Its source defaults IKHOKHA_MODE to test and returns HTTP 503 live_checkout_disabled unless the runtime mode is exactly live. The actual environment value was not inspected. The public GET endpoint could not be independently opened, so no availability claim is made.

The WebStart core webhook is version 17. For Business of Music it verifies the signed callback, checks the order/paylink/product/amount/currency mapping, independently checks iKhokha provider status and exact amount, then marks the order paid/fulfilment-ready. It does not write the iz_payment_receipts row required by the current Business of Music download-token RPCs; this handoff remains a specific engineering gap.

## Policy outcome

- iKhokha remains the sole approved payment provider.
- I-CONNECT live payment gate remains NO_GO.
- Business of Music remains non-purchasable/non-deliverable until the receipt-to-asset-to-delivery chain is joined and tested.
- No Stripe, PayFast or Paystack transaction was attempted.
- No payment credential, merchant setting, database row, Edge Function or activation gate was changed.
