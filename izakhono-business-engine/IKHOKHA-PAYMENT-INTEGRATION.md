# IZAKHONO Business Engine — iKhokha payment integration

Business Engine checkout now creates a one-time ZAR payment intent through the central IZAKHONO PAY service. iKhokha is the only external payment provider. Stripe checkout and webhook handling have been retired.

## Required server-side configuration

- `IZAKHONO_PAY_URL` — the deployed IZAKHONO PAY API base URL (not the dashboard URL unless it serves the API)
- `IZAKHONO_PAY_API_KEY` — the merchant API key for the registered `kora` merchant
- `IZAKHONO_PAY_APP_SLUG=kora`
- `IZAKHONO_PAY_WEBHOOK_SECRET` — the merchant webhook signing secret
- `BUSINESS_ENGINE_APP_URL` — the HTTPS origin used for customer return/cancel URLs

Never expose these values in browser code.

## Central merchant webhook registration

In the IZAKHONO PAY merchant configuration:

- set the KORA merchant webhook URL to `https://<business-engine-host>/api/payments/ikhokha/webhook`
- set `webhook_secret_env` to `IZAKHONO_PAY_WEBHOOK_SECRET`
- ensure the webhook host is included in `MERCHANT_WEBHOOK_ALLOWED_HOSTS`

The merchant webhook endpoint verifies the timestamped HMAC signature, merchant scope, iKhokha provider, ZAR currency and exact expected initial invoice amount before activating the order.

## Verified event activation contract

The central IZAKHONO PAY merchant webhook emits `payment.paid` for a verified iKhokha transaction. Business Engine records that event and activates it only when:

- `provider=ikhokha` and `event_type=payment.paid`;
- the event is bound to an existing commercial order;
- the order is `payment_pending`, or is already paid/provisioning/active for idempotent replay.

Retired Stripe event names and events for cancelled/failed/draft orders are ignored. The activation routine creates the onboarding job only after these checks. A rollback-safe SQL integration test is maintained at `supabase/tests/ikhokha_payment_event_activation.sql`.

## Billing boundary

The checkout amount is the setup fee plus the first month. This integration does not claim automatic recurring collection. Subsequent monthly renewals must be invoiced and collected through an approved iKhokha payment request workflow until recurring billing is separately verified and implemented.

## Release gate

Do not activate real-money checkout until the merchant API key, callback secret, allowlisted HTTPS origin, iKhokha credentials, signed webhook round trip, settlement and reconciliation have been verified end to end.
