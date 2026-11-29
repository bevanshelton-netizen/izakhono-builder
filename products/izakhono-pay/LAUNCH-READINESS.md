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

These are platform capabilities, not proof that a production acquiring route is connected. The repository contains two distinct PAY Worker entrypoints. `src/index.js` already implements the iKhokha iK Pay API flow: signed payment-link creation, `/api/v1/intents` and authenticated status lookup, signed webhook verification, and a server-to-server iKhokha status check before marking an intent paid. However, `wrangler.jsonc` currently selects `src/index.ts`, a separate D1 Worker that registers only `IzakhonoSandboxProvider` and exposes a different API. Therefore the iKhokha-capable JavaScript runtime is not the entrypoint selected by the current Wrangler configuration. This runtime/configuration split must be resolved and tested before any storefront is connected or credentials are configured.

## Current launch blockers

### 1. iKhokha merchant and API activation

The account owner must complete the iKhokha merchant/API setup and configure the Application ID and Application Secret only in the authorised server-side secret store. Credentials must never be committed to source, exposed to browsers, pasted into ChatGPT, or placed in pull-request comments.

The immediate engineering task is to select and configure the intended canonical runtime, or port the already-written iKhokha flow into the TypeScript Worker, then register it behind explicit environment and merchant-readiness controls. The currently selected TypeScript runtime must not be treated as iKhokha-capable.

### 2. Canonical API and payment-state contract

The canonical merchant API must expose a stable create-intent response and authenticated intent-status lookup for consuming storefronts. It must return and verify the exact merchant app, amount, currency, internal intent ID, provider route, provider reference and canonical paid timestamp. A storefront order is bound to the returned intent ID in its own order ledger; it must not assume the gateway exposes an `merchant_reference` property unless that field is explicitly added to the gateway contract.

The currently selected TypeScript D1 Worker exposes `POST /v1/payment-intents` and `GET /v1/payment-intents/{id}`; the existing iKhokha-capable JavaScript runtime and Topic PDF checkout use `POST /api/v1/intents` and `GET /api/v1/intents/{id}`. The Topic PDF checkout adapter has now been corrected to the JavaScript runtime's actual response fields: `id`, `reference`, `app_slug`, `amount_minor`, `currency`, `routed_provider`, `status`, `checkout_url`, `provider_reference` and `paid_at`. This contract correction does not resolve the Wrangler entrypoint split.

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
3. Resolve the Wrangler entrypoint split: either make the iKhokha-capable JavaScript runtime the explicitly selected deployment target with its own reviewed migration set, or port its tested iKhokha implementation into the selected TypeScript runtime. Keep production disabled by default.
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

The Topic PDF product-linked storefront and gated checkout are committed on draft PR #813. The earlier Topic PDF Catalogue CI run on `6ef9863ee48ab1feff74448d3814cbfe46b0aa9c` completed successfully; the newest contract and documentation commits do not yet have a confirmed fresh CI result. The JavaScript gateway contains iKhokha request signing, link creation, callback signature validation and independent provider-status verification, but the current Wrangler configuration selects a separate TypeScript Worker that only registers the sandbox provider. The Topic PDF adapter was corrected to the JavaScript gateway's actual response schema, including strict iKhokha checkout-domain validation. The runtime/entrypoint and migration-set split, merchant credentials, verified production route, external end-to-end test and deployment are not resolved. Topic PDF checkout remains disabled; USD remains blocked; TPDF-001 remains unreleased. No live payment or production activation has occurred.
