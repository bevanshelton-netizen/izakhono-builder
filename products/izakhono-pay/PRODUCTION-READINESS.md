# I-Pay — Production Readiness

## Current state

I-Pay is a controlled-pilot, non-custodial payment orchestration layer. The database lifecycle, merchant API, reconciliation records, refund requests, dispute records, settlement records, provider webhook, merchant vault and iKhokha payment-link adapter are implemented.

The controlled iKhokha-labeled lifecycle acceptance suite passed 6/6 checks. This is an internal database test only. It did not call iKhokha and did not move money.

**Live money movement remains OFF.**

The legacy Cloudflare D1 Worker is not a production provider runtime. Its production configuration is disabled, and payment-intent creation/webhook mutation fail closed. Only the guarded Supabase Edge Functions are approved for provider execution.

## Verified configuration snapshot — 31 December 2026

- iKhokha is the only enabled external live-routing rule.
- PayFast, Paystack and Ozow routing rules and provider-account records are disabled. The internal sandbox route remains available only for test-environment traffic.
- The iKhokha provider account is recorded as `configured`, not independently live-verified.
- The merchant API-key inventory contains an active test-environment demo key only; no production merchant API key is recorded.
- No payment intents or provider transactions were present in the inspected I-Pay database at this audit point.

This is why live money movement remains OFF. Do not promote the provider account or create production checkout until the production merchant key, iKhokha credentials, account binding and provider acceptance evidence are securely installed and verified.

## Provider boundary

I-Pay owns merchant experience, payment intent lifecycle, idempotency, transaction state, provider-event records, reconciliation, reporting and replaceable provider adapters. An authorised provider remains responsible for regulated payment processing, acquiring, clearing, settlement and custody unless and until IZAKHONO obtains all required authorisations.

## iKhokha integration

- Payment-link creation: `izakhono-pay-ikhokha-payment-link`
- Signed callback ingestion: `izakhono-pay-ikhokha-webhook`
- Readiness preflight: `izakhono-pay-provider-preflight`
- Credentials: `IKHOKHA_APP_ID` and `IKHOKHA_APP_SECRET` in Supabase Edge Function secrets only.
- Amounts: ZAR minor units (cents).
- Request authentication: HMAC-SHA256 over the escaped API path plus the exact serialized request body.
- Webhook authenticity: verify the iKhokha application ID and signed callback before recording the event.
- Fulfilment: remains withheld pending authoritative reconciliation.

The payment-link endpoint also checks the merchant API key, merchant ownership of the transaction, provider connection, activation control and launch gate. It refuses to call the live provider while any required gate is closed.

The public iKhokha integration guide does not establish a separate sandbox hostname or a sandbox request mode. Do not describe the provider sandbox as tested until iKhokha confirms the correct sandbox endpoint and account credentials.

## Remaining production gates

1. Configure the iKhokha application ID and secret securely in Supabase.
2. Bind the verified iKhokha external account reference to the IZAKHONO merchant account and verify checkout capability.
3. Verify the acquiring/regulatory arrangements and register the required evidence.
4. Confirm the correct iKhokha sandbox or controlled test environment with iKhokha and run provider-generated payment and callback tests.
5. Verify signed webhook success, failure, replay and mismatch handling.
6. Complete a controlled production end-to-end transaction only after acquiring approval and provider approval.
7. Reconcile provider transaction, fee, refund and settlement data.
8. Complete the public-domain DNS/SSL activation and final operational acceptance.

## Non-negotiable controls

- Never bypass the launch gate.
- Never expose service-role credentials or provider secrets.
- Never accept raw PAN/CVV or track data into the IZAKHONO vault.
- Never treat a database acceptance test as a provider transaction or regulatory approval.
- Never mark an unverified provider connection as ready.
- Never enable live money movement until all required evidence is verified.
- Keep providers replaceable and preserve IZAKHONO's ownership of its application code, data and operating controls.
