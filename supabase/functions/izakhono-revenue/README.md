# IZAKHONO Revenue Edge Function

Project: WebStart `yfawrenhudjomhnglfhq`
Function slug: `izakhono-revenue`
Deployment verification: active function version 19, 31 December 2026. This release corrected checkout wording only; it did not create a payment, verify a provider transaction, or activate course entitlements.

## Routes
- `GET ?offer=fais-re5`: redirects to the configured RE5 iKhokha destination.
- `GET ?offer=fais-bundle`: redirects to the configured RE5 + RE1 iKhokha destination.
- `GET ?health=1`: returns a non-sensitive service and route health summary.
- `POST`: captures FAISReady professional-exam payment-link requests into `public.faisready_professional_exam_leads`.

## Lead-intake controls
- Origin allowlist for the FAISReady public domains.
- Supabase project API-key header required at the edge.
- Strict field validation, required contact consent and a honeypot.
- Keyed HMAC of the request network identifier; raw IP is not stored.
- Five requests per hashed network identifier per ten-minute window.
- Server-side writes use the service-role key; the table has RLS enabled and no public table policies.
- The endpoint returns a lead reference only; it does not mark an order paid or grant an entitlement.

## Deployment
This function is intentionally configured with `verify_jwt = false` because it is a public checkout redirect and lead-intake endpoint. The function implements origin checks, API-key presence, validation, consent and rate limiting; all database access is performed server-side with the service role. Never put the service-role key in browser code.

The RE1 R399 payment URL is not verified. RE1 requests are captured for follow-up; do not add a direct RE1 checkout redirect until the exact merchant URL is confirmed.
