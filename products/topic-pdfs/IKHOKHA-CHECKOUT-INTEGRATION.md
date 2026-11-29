# iKhokha connection and checkout acceptance

## Architecture decision

Topic PDF checkout must call the central **IZAKHONO PAY** intent API. The Topic PDF application must never store iKhokha Application Secrets, call iKhokha directly, or expose provider credentials to a browser. IZAKHONO PAY is the provider boundary and selects iKhokha as the configured primary route. This keeps the integration reusable by other IZAKHONO businesses and makes iKhokha replaceable without changing each storefront.

The Topic PDF checkout currently expects the IZAKHONO PAY server contract:

- Create: `POST /api/v1/intents`, with `x-izakhono-app`, `x-izakhono-key`, and an idempotency key.
- Request amount is integer minor units; Topic PDF ZA order is exactly `10000 ZAR`.
- The intent must identify the app, merchant order reference, amount, currency, provider route, intent ID, reference, status and checkout URL.
- Provider route must be `ikhokha`; other provider routes are rejected.
- Verify: server-to-server `GET /api/v1/intents/{intentId}`. Only an exact, canonical paid intent routed through iKhokha may grant a customer entitlement.
- Customer browser return, screenshot, email, or submitted payment reference is never proof of payment.

## iKhokha account setup

The account owner generates API credentials in the iK Dashboard:

1. Sign in to the iK Dashboard.
2. Open **Integrations → Payment API**.
3. Select **Generate New iK API Key**.
4. Copy the Application Key and Application Secret.
5. Enter them only into the authorised IZAKHONO PAY server-side secret-management process once that process is available and approved.

Never paste the Application Secret into ChatGPT, a GitHub issue/PR, source code, public JavaScript, a screenshot, email, or a customer-facing form. If exposed, rotate it with iKhokha.

Official iKhokha references:
- Developer integration guide: https://developer.ikhokha.com/overview
- iKhokha setup guidance: https://help.ikhokha.red/getting-paid-online/payment-gateway/connect-ik-pay-api-to-a-custom-website-or-platform

## Provider adapter implementation and contract facts to validate in IZAKHONO PAY

The repository already contains iKhokha-specific implementation source under `products/izakhono-pay/supabase/functions/izakhono-pay-ikhokha-payment-link` and `products/izakhono-pay/supabase/functions/izakhono-pay-ikhokha-webhook`, plus signing/status helpers in `products/izakhono-pay/src/core.js`. These are the canonical provider implementation candidates; do not create a second provider adapter in the Topic PDF application. Current source and launch-readiness documentation still show the merchant connection, credentials and external provider E2E as pending. The linked Supabase account available to this build does not currently list a dedicated IZAKHONO PAY project, so no deployed provider runtime or secret configuration has been verified.

The iK Pay API documentation describes payment-link creation at:

`POST https://api.ikhokha.com/public-api/v1/api/payment`

The request includes the Application ID (`IK-APPID`), an HMAC-SHA256 signature (`IK-SIGN`), an integer amount in the currency's smallest unit, currency, a unique external transaction ID and callback/success/failure/cancel URLs. A successful response includes `responseCode`, `paylinkUrl`, `paylinkID` and `externalTransactionID`.

iKhokha callbacks include `ik-appid` and `ik-sign`; the documented signature is based on HMAC-SHA256 over the callback path plus the JSON request body. The documentation also describes payment-status lookup by payment-link ID or external reference, including `GET /public-api/v1/api/getStatus/external?externalReference=...`, which returns the payment-link ID, status, amount and timestamp. The D1 helper `buildIkhokhaStatusRequest` signs the status request path without the query string. Keep that behavior consistent with the central PAY implementation unless an approved iKhokha test proves otherwise. IZAKHONO PAY must validate callback signatures and independently query iKhokha's canonical payment status before marking an intent paid. Callback delivery alone must not grant access.

The public documentation exposes a currency field and illustrates ZAR. It does not, by itself, establish that this merchant account can collect and settle USD. Therefore the Topic PDF international US$7 route remains disabled until iKhokha confirms the merchant's USD capability and IZAKHONO PAY demonstrates exact USD intent and status verification.

## Acceptance test before activation

Run this sequence in an iKhokha-approved test mode or other non-production test arrangement:

1. Create an order for one published test product. Server-resolved amount must be exactly 10000 minor units and currency ZAR.
2. Confirm the intent is routed to iKhokha and the returned merchant/order reference, amount and currency exactly match the stored order.
3. Complete a successful test payment. Confirm the signed callback is validated and the central gateway retrieves the canonical payment status.
4. Return to the storefront. Confirm that the browser return alone cannot grant access and that server verification does.
5. Confirm exactly one active entitlement is created for the correct customer and publication, and that only that PDF can be downloaded.
6. Repeat the callback and verification requests. Confirm idempotent processing and no duplicate entitlement.
7. Test declined, cancelled, pending, wrong-amount, wrong-currency, wrong-merchant, wrong-provider, altered-signature and replayed callbacks. None may grant access.
8. Test two simultaneous checkout attempts for the same customer/product. The database permits only one pending order.
9. Reconcile the intent against iKhokha transaction history and confirm the amount and provider reference.
10. Test refund/revocation and repurchase handling before launch.

## Activation gates

Do not activate live checkout until all of the following are evidenced:

- iKhokha account/API credentials are configured as server-only secrets in IZAKHONO PAY.
- iKhokha primary provider route is enabled for the Topic PDF merchant.
- Billing-country verification is independently configured and tested.
- Central gateway create-intent, callback-signature and canonical-status checks pass.
- Topic PDF checkout, migration and entitlement tests pass on the exact release commit.
- A test payment and reconciliation have passed.
- TPDF-001 has independently passed evidence, rights, editorial, specialist-if-applicable, PDF QA and owner-release gates.
- The owner explicitly authorises production activation.

Current state: the product-linked Topic PDF storefront and gated checkout code are committed on the draft development branch. The Topic PDF checkout currently expects a generic IZAKHONO PAY `/api/v1/intents` facade; the source inspected for the central PAY product exposes a different D1 `/v1/payment-intents` interface and separate Supabase Edge Functions. This API-contract mismatch must be resolved before checkout can call the actual central payment runtime. The available Supabase connection does not show a dedicated IZAKHONO PAY project. No iKhokha credentials have been received or configured, no migration has been applied remotely, no live payment has been processed, and the checkout feature flag remains disabled.
