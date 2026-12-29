# THE BUSINESS OF MUSIC — Cross-System Fulfilment Bridge Gate
Date: 29 December 2026

## Executive decision

Do not enable automatic customer delivery or change the public download RPC permissions yet. The payment authority and book-order/download system currently reside in separate Supabase projects, and there is no verified, authenticated bridge between them.

The safe target architecture is to retain IZAKHONO PAY as the iKhokha payment authority and the WebStart project as the book order/asset/entitlement authority. A narrowly scoped, authenticated service-to-service event must join them only after the payment is authoritatively confirmed.

## Verified system boundaries

### Book orders and download entitlements
- Supabase project: `yfawrenhudjomhnglfhq` (IZAKHONO WebStart; ACTIVE_HEALTHY).
- Contains `public.business_of_music_orders`, `public.business_of_music_assets`, `public.business_of_music_download_tokens`, and `public.iz_payment_receipts`.
- The inspected production records previously showed two book orders, both `test_mode=true`; zero book asset rows; zero verified `business-of-music` payment receipts; three token rows (none valid unused at the time of the prior count).
- `claim_business_of_music_download(text)` and `consume_business_of_music_download(text)` are service-role-only.
- `issue_business_of_music_download(text)` is executable by anon/authenticated and performs paid-order/verified-iKhokha-receipt checks before issuing a 30-minute hashed token. This still creates a first-claim risk if a valid payment reference is disclosed.
- Repository-wide source search found no tracked application caller for the three book-download RPCs. This is not proof that no external or untracked caller exists.

### IZAKHONO PAY / iKhokha authority
- Supabase project: `qczsgkuqfehrrqebnrbi` (I-CONNECT; ACTIVE_HEALTHY).
- Deployed `izakhono-pay-ikhokha-webhook` is ACTIVE at version 3 with JWT verification disabled because it verifies iKhokha's signed callback itself.
- The deployed webhook verifies IK-APPID / IK-SIGN, records the provider event idempotently, resolves the immutable payment-link intent and original transaction, queries the authoritative iKhokha external-reference status, and checks paylink ID, amount and ZAR currency.
- On success it calls `pay_process_verified_provider_event` and deliberately responds with `fulfilment_released=false`. It does not call the WebStart book-order or token functions.
- The I-Pay source documentation explicitly says fulfilment is not released by the webhook.
- Current I-Pay live activation record: provider `ikhokha`, `live_enabled=false`, `gate_decision=NO_GO`.
- Current I-Pay inventory showed one merchant account, no provider-connection rows, and no merchant API credential rows. This is not a verified production checkout path for the book.
- The I-Pay payment-link function refuses to create a live payment link unless its environment flag, provider connection and database gate are all GO.

### Existing book checkout page
- The inspected campaign page links directly to the iKhokha hosted checkout URL.
- The page source does not contain a verified webhook receiver, authenticated status reconciliation, order mapping, or secure fulfilment callback.
- A checkout URL or customer success redirect is not payment evidence.

## Required architecture before implementation

1. Create a server-side book order intent in the WebStart project with an unpredictable, unique external transaction reference, fixed product code, exact amount/currency, and non-test status. Do not accept customer-supplied price or paid status.
2. Bind that reference to a merchant-owned I-Pay payment transaction. The I-Pay merchant account, API credential, provider connection and launch gate must be properly configured and independently approved. Do not bypass the current NO_GO gate.
3. Preserve the I-Pay webhook as the only iKhokha callback authority. Only after authoritative iKhokha status and immutable intent checks succeed may the I-Pay server issue a signed internal event to WebStart.
4. Authenticate that cross-project event with a dedicated high-entropy service secret or an equivalent verified service identity. Keep it server-side in both projects; never place it in browser code, a URL, repository, or customer-facing page.
5. In WebStart, validate the internal event signature, timestamp/replay window, event ID, provider, transaction reference, product, amount, currency and authoritative paid status. Resolve exactly one matching non-test book order. Use a database transaction/row lock and unique idempotency key.
6. Record the verified receipt with source event identity and payload hash. Do not trust client redirects, browser input, or an unverified callback.
7. Invoke the existing service-role-only claim function from the trusted server path. Deliver only a verified, approved book asset through the secure consume path. Do not return raw asset content in public RPC responses.
8. After end-to-end acceptance, revoke anon/authenticated execute on `issue_business_of_music_download(text)` while retaining service-role access only if required. Confirm no legitimate caller still depends on the old public RPC.
9. Keep payment failure, mismatched amount, unknown order, duplicate/conflicting event, replay, concurrency, expired token, reused token, missing asset, and delivery failure in manual-review or fail-closed states. Do not mark delivery complete until actual secure delivery is confirmed.

## Acceptance evidence required

- No provider call or money movement in unit tests.
- Valid signature + authoritative PAID + exact amount/product/order yields one receipt and one claim only.
- Invalid signature, missing/old timestamp, replay, conflicting duplicate, wrong amount, wrong currency, wrong paylink, unknown transaction, failed/pending status and test-mode order cannot issue a token.
- Two concurrent identical events yield one receipt/claim and deterministic duplicate response.
- An unrelated order cannot be fulfilled by reusing a transaction reference.
- Download token is hashed at rest, expires, is single-use, and cannot be claimed or consumed by anon/authenticated.
- Missing/unapproved asset blocks delivery.
- Delivery failure remains retryable without issuing duplicate customer entitlements.
- Live test requires an explicitly approved I-Pay launch gate, verified provider connection and merchant credentials; no production enablement is implied by code tests.

## Current action status

- Read-only source and database metadata inspections completed.
- No production grants, functions, secrets, payment settings, orders, receipts, tokens, assets, or deployments changed.
- No external payment request or money movement performed.
- Current decision: HOLD implementation of cross-project live bridge until merchant/payment configuration and service-to-service authentication are established. Continue with isolated code-level contract and tests only; keep public RPC exposure as a tracked remediation candidate until safe caller replacement is proven.
