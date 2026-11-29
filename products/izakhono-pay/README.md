# IZAKHONO PAY V1

**The African Business Money Operating System**

IZAKHONO PAY owns the merchant experience, payment intent lifecycle, idempotency, event model, ledger metadata and reconciliation control plane. Regulated partners handle regulated money movement until IZAKHONO is appropriately authorised.

## V1 capabilities

- Merchant registration/status and merchant API keys
- Payment intents and payment links
- Hosted-checkout contract
- Idempotency keys
- Single-provider policy: iKhokha only for external payments
- iKhokha payment-link creation adapter
- Signed iKhokha webhook ingestion
- Transaction/event ledger records
- Refund request, dispute and settlement records
- Reconciliation controls
- Merchant dashboard API
- Merchant-scoped token vault for provider payment-method references
- Controlled database acceptance suite

## Flow

Merchant → IZAKHONO PAY API → Payment Intent → iKhokha Payment Link → Signed Webhook → Ledger → Reconciliation → Merchant Dashboard

iKhokha is the only approved external payment provider. No Stripe, PayFast, Paystack or automatic provider failover is enabled. IZAKHONO PAY remains the transaction system of record.

## Security

- Never store PAN, CVV or track data.
- Require merchant API-key authentication and merchant scoping.
- Require idempotency for money-moving commands.
- Verify provider webhooks before state mutation.
- Keep provider secrets server-side in Supabase Edge Function secrets.
- Require explicit customer consent references before tokenizing provider payment-method references.
- Keep live checkout behind the independently evaluated launch gate.

## Deployment source

Supabase Edge Function source is versioned under `supabase/functions/`. See [iKhokha pilot deployment](docs/IKHOKHA-PILOT-DEPLOYMENT.md) for required secrets, provider connection setup and launch controls.

## Live status

The internal iKhokha-labeled acceptance suite passed 6/6 checks without calling the provider or moving money. The platform remains controlled-pilot only until provider credentials, account binding, acquiring approval, external provider testing and public-domain DNS/SSL are verified.
