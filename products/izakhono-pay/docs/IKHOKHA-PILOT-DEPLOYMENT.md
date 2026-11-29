# IZAKHONO PAY — iKhokha controlled pilot deployment

## Current implementation

- Payment-link creation is implemented in `supabase/functions/izakhono-pay-ikhokha-payment-link`.
- Signed provider callbacks are handled by `supabase/functions/izakhono-pay-ikhokha-webhook`.
- The webhook accepts only valid `IK-APPID` / `IK-SIGN` callbacks and records provider events idempotently.
- The merchant vault authenticates every request with an IZAKHONO PAY merchant API key and scopes every record to the merchant account.
- The payment-link endpoint requires an authenticated merchant API key, a matching merchant-owned transaction, a ready iKhokha provider connection, and a positive production launch decision.
- All provider credentials remain server-side in Supabase Edge Function secrets.

## Required Supabase Edge Function secrets

Configure these in the Supabase project settings, never in source control or chat:

- `IKHOKHA_APP_ID`
- `IKHOKHA_APP_SECRET`

The iKhokha public integration guide identifies the application ID as the application key ID and uses it as the request's `entityID`. The request signature is HMAC-SHA256 over the escaped API path plus the exact serialized JSON request body.

The endpoint uses `https://api.ikhokha.com/public-api/v1/api/payment`, ZAR amounts in cents, and the `securepay.ikhokha.red` payment-link host. The public guide does not establish a separate sandbox API hostname or a sandbox request mode. Do not claim a sandbox provider transaction has been tested until iKhokha supplies and confirms the applicable sandbox endpoint and credentials.

## Additional provider connection setup

The merchant's iKhokha external account reference must be supplied from the merchant's own iKhokha account records. Use `pay_prepare_ikhokha_connection(merchant_account_id, external_account_ref, capabilities)` to create a pending connection. Do not fabricate this reference or mark the connection ready without provider-side verification.

## Production gate

The checkout function will not call iKhokha unless all of these are true:

1. Both iKhokha credentials are configured.
2. The merchant API key owns the transaction's merchant account.
3. The transaction is a ZAR iKhokha transaction.
4. The provider connection is ready/active and has checkout capability.
5. `IKHOKHA_LIVE_CHECKOUT_ENABLED=true`.
6. The latest database launch gate returns `GO` with `money_movement_allowed=true`.
7. The iKhokha activation control returns `live_enabled=true` and `gate_decision=GO`.

Do not set the live flag or alter activation evidence to bypass any missing approval, provider verification, or production test. A database acceptance test is not a real provider payment.

## Controlled acceptance suite

Run `select public.pay_run_acceptance_suite();` after applying the migration. It exercises transaction, status, reconciliation, refund-request, dispute and settlement records using iKhokha as the provider label. It never calls the provider and never moves money.

## Official provider reference

https://developer.ikhokha.com/overview
