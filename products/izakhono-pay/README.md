# I-Pay V1

**The African Business Money Operating System**

I-Pay owns the merchant experience, payment intent lifecycle, idempotency, event model, ledger metadata and reconciliation control plane. Regulated partners handle regulated money movement until IZAKHONO is appropriately authorised.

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

Merchant → I-Pay API → Payment Intent → iKhokha Payment Link → Signed Webhook → Ledger → Reconciliation → Merchant Dashboard

iKhokha is the only approved external payment provider. No Stripe, PayFast, Paystack or automatic provider failover is enabled. I-Pay remains the transaction system of record.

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

The Cloudflare D1 Worker files under `src/` are retained for isolated legacy/sandbox compatibility only. They are not an approved production payment runtime: production payment-intent creation and iKhokha webhook mutation fail closed. Do not deploy the D1 Worker as a live payment route. The guarded Supabase Edge Functions above are the sole production provider execution surface.

## Live status

The internal iKhokha-labeled acceptance suite passed 6/6 checks without calling the provider or moving money. The platform remains controlled-pilot only until provider credentials, account binding, acquiring approval, external provider testing and public-domain DNS/SSL are verified.


## iKhokha authoritative reconciliation

The iKhokha webhook is treated as a signed notification, not proof of payment. The webhook handler resolves the immutable payment-link intent, checks the original transaction, queries iKhokha's external-reference status endpoint, and only then updates payment state when the returned paylink ID and amount match exactly. Only ZAR is supported by this status-reconciliation contract.

Settlement-fee reconciliation remains a separate step and requires the provider settlement report; the payment-status endpoint does not prove the actual fee. Fulfilment is not released by the webhook. The live activation gate remains closed until provider credentials, provider-account binding, SARB/acquiring evidence and external end-to-end testing are verified.


## Merchant and benefits service boundaries

- The merchant dashboard uses `izakhono-pay-merchant-api`, authenticated with a merchant API key and restricted to the configured dashboard origin for browser access. Transaction reads are bounded to 1–100 records and are never cached.
- The obsolete `izakhono-pay-merchant` endpoint is retired; it called legacy RPC names that are not part of the current schema.
- The non-executing provider bridge stub fails closed and must not be treated as a provider integration.
- Benefits evaluation is an internal service operation only. It requires the Supabase service-role bearer, a verified succeeded iKhokha transaction, exact stored amount/currency, a customer UUID and transaction-derived idempotency. Client-supplied payment events cannot create benefits.

## Standalone mobile merchant workspace

The installable I-PAY workspace is served at `/devices` and uses the existing merchant-scoped payment APIs. It supports merchant API-key connection, sales/activity overview, payment-link creation, copy/share, printable receipts and app installation. Its service worker caches only the same-origin application shell; it does not cache API responses, payment data or credentials.

- `GET /devices` — mobile merchant workspace
- `GET /device.webmanifest` — install metadata
- `GET /device-icon.svg` — app icon
- `GET /device-sw.js` — application-shell-only service worker

The workspace is not a substitute for native certified SoftPOS. Tap-to-Phone, physical terminal acceptance and live payment processing remain disabled until the relevant acquiring partner, merchant approval, credentials, scheme/device certification and production release evidence are in place.

See [PRODUCT-COMPLETION-SPEC.md](./PRODUCT-COMPLETION-SPEC.md) for the complete product scope, architecture, merchant lifecycle, compliance/security requirements, partner requirements, acceptance criteria and launch gates.

