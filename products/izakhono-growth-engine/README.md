# IZAKHONO Growth Engine

Owned-first client-acquisition and growth orchestration for the IZAKHONO portfolio.

This is the portfolio's original Zeely-class equivalent. It does **not** copy Zeely branding, code or proprietary workflows. It composes IZAKHONO's existing owned systems into one operating layer:

`Product -> Growth Engine -> IZAKHONO CREATE -> IZAKHONO ADS -> audience -> lead/sale -> IZAKHONO CRM -> IZAKHONO REVENUE`

## What v0.3 does

- Portfolio campaign command centre.\n- Diagnosis-first 6-question Growth Check with business-stage segmentation, lead priority scoring and three-action prescriptions.\n- Next-step funnel for Start Now, WhatsApp contact, strategy session or proposal requests.
- Product-specific campaign pack generation.
- Verified live-product launch packs with WhatsApp, email, LinkedIn, organic-social and short-video variants.
- Direct routing from approved campaign pages to the verified live product destination; gated products remain enquiry-only.
- Multi-channel copy variants for WhatsApp, email, social, short video and B2B outreach.
- Landing/enquiry pages for approved offers.
- Consent-aware lead capture without advertising IDs, cookies or behavioural tracking.
- Server-side lead queue with CRM handoff adapter, bounded retry schedule and admin-triggered retry worker.
- Aggregate campaign and lead dashboard.
- Explicit conversion gates: campaigns cannot be marked ready for public distribution when their destination is unverified.
- Owned-first Docker package for NODE01; external deployment remains a reversible resilience option.

## Safety and commercial rules

- IZAKHONO CREATE remains the creative source of record.
- IZAKHONO ADS remains the distribution/spend control layer.
- No campaign spend is authorised by this service.
- No automated cold-spam blasting.
- No misleading claims, fake urgency or fabricated testimonials.
- Regulated products stay compliance-gated.
- No behavioural surveillance, tracking cookies or advertising IDs.
- Public-live status requires independent HTTPS and end-to-end conversion verification.

## API

- `GET /health`
- `GET /api/dashboard`
- `GET /api/campaigns`
- `GET /api/campaigns/:slug/launch-pack`
- `POST /api/campaigns/generate`
- `POST /api/public/lead`\n- `POST /api/public/growth-diagnostic`\n- `POST /api/public/growth-diagnostic/lead`\n- `GET /growth-check/`
- `GET /api/leads` (admin token)
- `POST /api/leads/:id/push-crm` (admin token)\n- `POST /api/leads/retry-crm` (admin token; retries up to 25 due leads, bounded backoff, maximum 8 attempts before dead-lettering)
- `GET /l/:slug` generated landing/enquiry page

Write/admin calls use `Authorization: Bearer $GROWTH_ADMIN_TOKEN`. A trusted internal scheduler may call `POST /api/leads/retry-crm` periodically; do not expose this administrative route publicly or configure an unapproved external scheduler. CRM intake is idempotent by the stable lead `external_ref`, so delivery retries do not create duplicate CRM activities or automation events.


## Owned-page revenue and iKhokha checkout

The portfolio revenue panel records sales and refunds per registered property. Only owner-attested or provider-confirmed entries contribute to confirmed net revenue; unconfirmed entries remain in a separate pending amount. Payment references are deduplicated by property and event type.

iKhokha is integrated server-side through iK Pay API:
- `POST /api/checkout/ikhokha` creates a payment link for a registered property and offer (admin token).
- `POST /api/payments/ikhokha/callback` verifies the `ik-appid` and HMAC `ik-sign` callback, matches the stored external transaction and payment-link IDs, and records a provider-confirmed sale only for a successful callback.
- `GET /api/revenue/dashboard` and `GET /api/revenue/events` require the admin token.
- `GET /api/public/proof?property=<slug>` exposes only owner-confirmed sale messages with explicit public consent.

Configure these secrets only in the private IZAKHONO runtime secret store:
- `IK_APPID` — iKhokha Application ID.
- `IK_APPSECRET` — iKhokha Application Secret; never place it in browser code or source control.
- `IK_ENTITY_ID` — merchant/entity identifier required by the payment request.
- `IK_MODE` — mode value approved for the merchant integration.
- `GROWTH_PUBLIC_BASE_URL` — canonical public HTTPS origin used to construct callback and return URLs.
- `GROWTH_ADMIN_TOKEN` — strong private owner/admin token.

The callback URL registered with iKhokha must be exactly `https://<your-growth-engine-host>/api/payments/ikhokha/callback`. Keep payment API secrets out of chat, source code, client JavaScript, logs and screenshots. Do not enable live mode until iKhokha has approved the merchant credentials and a controlled test payment has passed. A payment success redirect alone never marks an order paid; the signed callback does.

The service now supports an owned PostgreSQL storage adapter. Configure `GROWTH_STORAGE=postgres` and a private `DATABASE_URL` in the IZAKHONO runtime secret store. The adapter uses the `pg` driver, TLS certificate verification by default, a bounded connection pool, parameterized SQL and a strict startup schema check. It refuses to start in PostgreSQL mode if the required tables are absent; it never runs migrations automatically.

Apply `db/001_growth_engine.sql` manually to the dedicated owned PostgreSQL database/schema after a verified backup, then set the runtime variables. Keep `GROWTH_PG_SSL` unset for verified TLS; only set it to `disable` for a deliberately isolated local test database. `GROWTH_STORAGE=json` remains the local-development default and is not the accepted production persistence mode.

Verified iKhokha success callbacks now use a PostgreSQL transaction: the matching payment order is locked with `SELECT ... FOR UPDATE`, the order is marked paid, and the provider-confirmed revenue event is inserted with a database uniqueness guard in the same transaction. Repeated callbacks cannot create duplicate revenue events. This code path is covered by adapter-level tests; it has not yet been exercised against the live owned PostgreSQL service.

The PostgreSQL schema includes leads, orders, revenue events and audit-log tables. Key owner revenue entries, payment-link creation, public lead creation, and verified/failed iKhokha callbacks now emit audit events; settlement audit records are committed in the same transaction as the payment update. Full coverage of every administrative action, audit export/retention policy and restore verification remain outstanding. Production acceptance still requires applying the migration on the owned database, live connection and read/write verification, backup/restore evidence, reconciliation/exception handling, iKhokha callback delivery verification and a controlled test payment before real sales are enabled.

## NODE01

```bash
docker build -t izakhono/growth-engine:0.2.0 products/izakhono-growth-engine
docker run -d --name izakhono-growth-engine --restart unless-stopped \
  -p 127.0.0.1:8096:8096 \
  -e GROWTH_ADMIN_TOKEN='replace-me' \
  -e GROWTH_DATA_DIR=/data \
  -v izakhono-growth-data:/data \
  izakhono/growth-engine:0.2.0
```

Put EDGE/TLS in front of the service. Do not expose the container port directly to the public internet.
