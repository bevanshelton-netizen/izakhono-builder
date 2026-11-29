# IZAKHONO PAY™ — Launch Readiness

**Status:** Controlled commercial pilot architecture  
**Primary South African payment route:** iKhokha, subject to merchant onboarding and verified provider activation  
**Live money movement:** OFF  
**Launch gate:** NO-GO until all required external evidence is verified.

## Verified platform capabilities

- Merchant registration and onboarding-status controls
- Payment-intent and payment-link lifecycle
- Idempotency and transaction-state records
- Provider-adapter boundary and replaceable routing architecture
- Signed webhook ingestion framework
- Transaction/event ledger metadata
- Refund request records
- Settlement/reconciliation records
- Merchant dashboard API
- Sandbox mode

These are platform capabilities, not proof that a production acquiring route is connected. The repository contains two distinct PAY Worker entrypoints. `src/index.js` implements the iKhokha iK Pay API flow: signed payment-link creation, `/api/v1/intents` and authenticated status lookup, signed webhook verification, and a server-to-server iKhokha status check before marking an intent paid. The production and sandbox deployment configs explicitly select `src/index.js`; the generic `wrangler.jsonc` selects the separate TypeScript Worker (`src/index.ts`), which registers only `IzakhonoSandboxProvider` and exposes a different API. The Topic PDF checkout contract targets the JavaScript runtime. To prevent cross-runtime schema contamination, the production and sandbox configs now point to a dedicated `migrations-merchant-runtime/` set containing the JavaScript runtime's core, merchant, webhook, reconciliation and staged-merchant migrations. The generic TypeScript config and its migration set remain separate and are not the Topic PDF live target. This configuration correction is committed; the dedicated migration set has passed the PAY CI disposable-local-D1 migration-apply and Worker dry-run checks. Remote production migration and deployment remain prohibited until the remaining launch gates pass.

## Current launch blockers

### 1. iKhokha merchant and API activation

The account owner must first confirm that the iKhokha profile is approved for trading. iKhokha's current Help Centre directs merchants to sign in to the iK Dashboard, open **Integrations → Payment API**, and select **Generate New iK API Key**. Copy the Application Key and Application Secret at creation time, then place them directly into the authorised server-side secret store. Never commit credentials to source, expose them to browsers, paste them into ChatGPT, or place them in pull-request comments. iKhokha states that profile verification may require business and identity details, a residential address and bank details, with supporting documents depending on business type; API keys are a separate integration step after account approval.

The immediate engineering task is to validate the explicit JavaScript production/sandbox deployment target and its isolated D1 migration set, then register it behind explicit environment and merchant-readiness controls. Do not use the generic TypeScript runtime for Topic PDF checkout.

### 2. Canonical API and payment-state contract

The canonical merchant API must expose a stable create-intent response and authenticated intent-status lookup for consuming storefronts. It must return and verify the exact merchant app, amount, currency, internal intent ID, provider route, provider reference and canonical paid timestamp. A storefront order is bound to the returned intent ID in its own order ledger; it must not assume the gateway exposes an `merchant_reference` property unless that field is explicitly added to the gateway contract.

The TypeScript D1 Worker exposes `POST /v1/payment-intents` and `GET /v1/payment-intents/{id}`; the iKhokha-capable JavaScript runtime and Topic PDF checkout use `POST /api/v1/intents` and `GET /api/v1/intents/{id}`. The Topic PDF checkout adapter has been aligned to the JavaScript runtime's response fields: `id`, `reference`, `app_slug`, `amount_minor`, `currency`, `routed_provider`, `status`, `checkout_url`, `provider_reference` and `paid_at`. Production and sandbox Wrangler configs now select the JavaScript runtime, while the generic Wrangler config still selects TypeScript; this distinction must remain explicit in local development and deployment instructions.

### 3. Provider webhook and canonical status verification

The iKhokha callback signature must be verified against the raw request body and documented signing rules. Callback receipt alone must not mark a payment paid. IZAKHONO PAY must independently retrieve the payment status from iKhokha and verify the payment-link/reference, amount, currency and final status before changing the canonical intent state.

Replay protection, duplicate callback handling, wrong-amount/currency/reference rejection, refund/reversal handling and reconciliation must be covered by automated tests.

### 4. Regulatory, acquiring and merchant approval

The relevant acquiring, merchant onboarding, settlement and regulatory arrangements must be verified for the actual business model and jurisdiction before production money movement. A successful internal test is not regulatory or acquiring approval.

### 5. External end-to-end and reconciliation test

A controlled external iKhokha test must prove payment-link creation, customer payment, signed callback validation, independent status lookup, canonical intent update, merchant ledger recording and reconciliation against the iKhokha transaction history.

## Activation sequence

1. Verify the iKhokha merchant account and the account's approved API capabilities.
2. Configure iKhokha Application ID and Application Secret as server-only secrets in IZAKHONO PAY.
3. Validate that production and sandbox deployments use `src/index.js` with `migrations-merchant-runtime/`; confirm the `topic-pdfs` merchant remains staged. Keep the generic TypeScript Worker and its migrations isolated. Confirm the migration set against a disposable D1 database before any remote migration. Keep production disabled by default.
4. Finalise and document the stable merchant API contract and canonical status endpoint.
5. Pass adapter, webhook, replay, idempotency, amount/currency, refund and reconciliation tests.
6. Complete an approved external test transaction and verify it against iKhokha records.
7. Verify the relevant acquiring, settlement and regulatory requirements.
8. Re-evaluate the launch gate and record evidence for each control.
9. Enable live provider processing only after an explicit owner approval and a verified GO decision.
10. Monitor transactions, reconciliation, alerts and settlement from the first controlled live transaction.

## Non-negotiable controls

- iKhokha is the selected primary South African route; do not silently substitute Stripe or another provider.
- Never bypass the launch gate or represent sandbox activity as real-money processing.
- Never expose service-role credentials, iKhokha Application Secrets, PAN or CVV.
- Keep provider credentials and webhook verification server-side.
- Require idempotency for money-moving commands.
- Independently verify canonical provider status before marking an intent paid or granting a product entitlement.
- Preserve provider independence so approved acquiring partners remain replaceable adapters.
- Keep international USD collection disabled until the merchant account and provider route demonstrate exact USD collection and status verification.

## Product direction

IZAKHONO PAY is the owned payment orchestration and merchant-control layer. Approved regulated/acquiring partners handle regulated money movement while IZAKHONO owns the merchant experience, payment intent lifecycle, routing controls, event ledger, reconciliation and reusable integration contract.

**IZAKHONO PAY → canonical merchant API → approved provider adapter → provider verification → ledger and reconciliation.**

## Current state

The Topic PDF product-linked storefront and gated checkout are committed on draft PR #813. Topic PDF Catalogue CI run `46275691322` and IZAKHONO PAY Alpha CI run `46275768019` completed successfully on 29 November 2026. PAY CI applied the isolated merchant migrations to disposable local D1 and completed the Worker dry-run bundle. These checks do not constitute remote production migration, provider certification or a live transaction. The JavaScript gateway contains iKhokha request signing, link creation, callback signature validation and independent provider-status verification. The GET status signature covers `pathname + search`, as required by the published Node sample's parsed URL path, and is covered by a regression test. Production and sandbox deployment configs select this JavaScript runtime; the generic Wrangler config still selects the separate TypeScript Worker. A dedicated merchant-runtime migration directory has been created and production/sandbox configs now reference it, avoiding the mixed migration directory and its duplicate `0001` prefixes. It includes a staged `topic-pdfs` merchant row, not an active merchant or API key. Guard tests now cover production/sandbox/CI runtime selection, unique migration prefixes and the staged merchant record. The CI workflow now applies the isolated migration set to a disposable local D1 database before bundling the Worker. The isolated migration apply and Worker dry-run have now passed in PAY CI run `46275768019`. Merchant credentials, verified production route, external end-to-end test and deployment are not resolved. Topic PDF checkout remains disabled; USD remains blocked; TPDF-001 remains unreleased. No live payment or production activation has occurred.
