# THE BUSINESS OF MUSIC — Checkout, webhook and delivery contract review — 2026-12-20

Read-only inspection of deployed WebStart Edge Function source, database functions and aggregate data, plus non-production code alignment in draft PR #1102. No credentials, customer data, payment references or secret values were read or changed.

## Deployed iKhokha checkout function

The active WebStart Edge Function izakhono-ikhokha-checkout is version 22 with verify_jwt=false. Its source defines:
- business-of-music: R149.00 ZAR, product code business-of-music.
- business-of-music-global: US$12.00, product code business-of-music-global.
- IKHOKHA_MODE defaults to test; the handler returns HTTP 503 live_checkout_disabled unless the configured mode is exactly live.
- The South African book offer creates a pending row in business_of_music_orders with test_mode=false only when the live-mode gate has been passed, then creates an iKhokha paylink and stores the paylink ID.

The actual IKHOKHA_MODE environment value was not inspected. The public GET endpoint could not be independently opened in this session. No live mode or checkout availability is claimed.

The deployed offer map does not include GBP10 or EUR10 checkout offers, although those prices were previously approved. The global checkout module supports USD12 only. The campaign's current sales-confirmation module accepts only ZAR149. Keep international checkout hidden until all approved currencies have matching server-side payment verification, order, receipt, asset and delivery contracts.

## Deployed iKhokha webhook

The active izakhono-core-ikhokha-webhook function is version 17 with verify_jwt=false. Its source:
- Verifies the iKhokha app ID and HMAC callback signature.
- Looks up the matching business_of_music_orders row by external transaction ID.
- Checks the stored paylink ID, product code, exact amount and currency.
- Performs a separate authenticated iKhokha getStatus lookup.
- Requires provider status PAID and the exact expected amount before setting the order paid and fulfilment_status ready.
- Records a server-trust portfolio growth purchase event.

The inspected Business of Music branch does not insert an iz_payment_receipts row. The separate issue/claim/consume download RPCs require a matching verified, signature-valid iKhokha receipt row for platform_slug business-of-music. The current aggregate database result is zero such receipts. Therefore the order-verification path and token-delivery path are not yet joined end to end.

## Delivery contract mismatches found and corrected in draft PR #1102

Before the latest non-production changes:
- Campaign sales-confirmation product ID was business-of-music-ebook-sa, while the deployed checkout and database order use product_code business-of-music.
- Campaign delivery asset key was business-of-music-sa-ebook, while the database download RPC expects content asset version SA-DIGITAL-2026-01.

Draft PR #1102 aligns the campaign contract and tests to:
- product ID: business-of-music
- delivery asset version/key: SA-DIGITAL-2026-01

These are source/test alignment changes only. They do not create the missing database asset or receipt.

## Remaining delivery gates

- business_of_music_assets contains no row for SA-DIGITAL-2026-01.
- iz_payment_receipts contains zero Business of Music receipts.
- The delivery adapter intentionally returns blocked when no email delivery provider is injected; no provider is configured in the campaign source.
- The static campaign page's previous Buy Button URL could not be independently opened. The dynamic checkout route could not be independently opened either.
- The two existing paid orders are test_mode=true; they are not commercial sales.

## Next safe actions

1. Retrieve and approve the canonical latest manuscript.
2. Build and validate the SA-DIGITAL-2026-01 content asset from that manuscript.
3. Join the verified webhook path to the required receipt ledger using an idempotent, reviewed change; preserve the exact iKhokha signature/status/amount/paylink checks.
4. Confirm the download token RPC can claim and consume exactly once and return the expected asset.
5. Configure an authorised delivery provider and test email delivery in a non-production environment.
6. Run an authorised iKhokha test transaction end to end; do not activate live mode until merchant readiness, security, reconciliation and delivery checks pass.
7. Resolve GBP/EUR offer support separately before exposing international checkout.

No production database, Edge Function, payment mode, secret, merchant setting, checkout URL, email provider or public page was changed.
