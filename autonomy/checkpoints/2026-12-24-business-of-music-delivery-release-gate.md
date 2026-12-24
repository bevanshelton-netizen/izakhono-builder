# THE BUSINESS OF MUSIC — delivery and release gate

Date: 24 December 2026

## Current deployment evidence
The connected Vercel account lists separate projects for:
- the-business-of-music
- the-business-of-music-buy
- the-business-of-music-market
- the-business-of-music-fulfillment
- the-business-of-music-store
- the-business-of-music-ad

The latest verified deployments for the main site, buy and market projects are READY and target production. They were built from the IZAKHONO builder repository's main branch at commit 23f18569e6c67429f1475d5dad183f0cc267bef2. Their deployment aliases are Vercel project aliases only; no custom book domain alias appeared in the deployment details inspected.

The fulfillment project (the-business-of-music-fulfillment) returned zero deployment records when queried directly. This confirms there is currently no Vercel deployment record for that project. No live digital-delivery release can be claimed from the current evidence.

## Runtime monitoring
- No runtime error clusters were returned for the buy project over the last 7 days.
- No runtime error clusters were returned for the market project over the last 7 days.
- No runtime error clusters were returned for the fulfillment project over the last 7 days. This is not evidence that it is functioning: the project has no deployment record to monitor.
- No runtime error clusters were returned for the main book site in the earlier 24-hour check.

## Release interpretation
- Main site / buy / market: deployment READY and production-targeted; end-to-end customer journey not verified.
- Fulfillment: not deployed; this is the blocking release gap for automated ebook delivery.
- Payment activation and actual iKhokha receipt-to-token-to-asset fulfilment have not been tested in this pass. No live payment or order mutation was performed.
- The latest inspected main-site/buy/market deployments expose Vercel aliases only. Domain mapping and customer-facing route health still need verification.

## Next safe work
1. Inspect fulfillment source, required environment variables, webhook/receipt contract, and deployment build settings.
2. Verify the asset version and download-token flow using a controlled non-customer test fixture in a safe environment.
3. Confirm exact iKhokha callback/receipt verification behavior and failure/replay handling.
4. Deploy only after build/config review and explicit confirmation that the release is ready to serve real customer traffic. Do not turn on payment or fulfilment merely because a build is READY.

## Changes made
- Read-only Vercel project/deployment/runtime-error inspection only.
- No deployments, aliases, DNS, environment variables, payment settings, database data, or customer records were changed.


## 24 December 2026 — source and fulfilment-state follow-up

### Live database state (aggregate counts only)
A fresh aggregate-only query returned:
- book assets: 0
- book orders: 2 total
- paid/ready production orders (test_mode=false): 0
- paid/ready test-mode orders: 2
- iKhokha receipts for platform_slug business-of-music: 0
- valid unused download tokens: 0

No order, receipt, token or customer rows were read.

### Existing source components
The repository contains a campaign implementation and a provider-neutral delivery contract/adapter under products/business-of-music-campaign:
- The payment link builder signs the iKhokha create-payment-link request and fixes the product amount at R149.00.
- The webhook helper validates signature and basic success fields; its own comments correctly require a separate authenticated iKhokha payment-status lookup before a sale is confirmed.
- The sale normalizer rejects anything other than a paid iKhokha R149 ZAR purchase with a provider transaction ID.
- The delivery contract creates an idempotency key from the provider transaction ID and expects customer email.
- The delivery adapter is deliberately fail-closed. Without an injected email provider it returns blocked / delivery-provider-not-configured. With a provider it passes the asset key as payload; it does not itself mint a secure download URL/token or prove an asset is available.
- A source-level hardening item remains in verifyPaymentStatus: it checks externalTransactionID only if the status response includes it. The caller should require an exact match to the locally stored transaction ID if the provider's authoritative response contract supplies that field.
- Existing source tests cover payment normalization, webhook signature checks, status checks, idempotent delivery IDs and the no-provider blocked path. The tests were inspected, not executed in this session.

### Release decision
The ebook delivery route is not ready for production: no asset is loaded, no production-paid order or verified iKhokha receipt exists, no valid download token exists, the fulfilment Vercel project is not deployed/live, and no email provider is configured in the inspected adapter. The main site/buy/market builds being READY does not close any of these fulfilment gaps.

No payment, webhook, email, database, asset, environment, domain or deployment settings were changed.
