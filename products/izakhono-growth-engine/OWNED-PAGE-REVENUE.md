# Owned-page revenue layer

This increment extends Growth Engine from campaign and lead capture into an owned-page revenue register.

## Portfolio lanes
- IZAKHONO ONE: software subscriptions, services and marketplace commissions.
- Kora: advertising, sponsorships, subscriptions, ticketing, livestreams and merchandise.
- IZA-TV: AVOD, SVOD, TVOD, advertising, sponsorships and PPV.
- Allegro-Vibez: artist promotion and partnership campaigns.
- Publishing: ebook, audiobook, print and education licences.
- Heir Digital: marketing contracts, web projects and managed services.
- SheltonAir: cargo enquiries, freight contracts and partnerships.
- Edu-Build is represented only as a separate customer organisation, not an IZAKHONO subsidiary.

## Revenue integrity
Revenue is recorded per property and offer with a payment reference. Amounts are stored in minor currency units. Refunds reduce confirmed net revenue. Unconfirmed manual entries are displayed as pending and are excluded from confirmed net revenue.

## iKhokha checkout
The server creates payment links through iK Pay API using private runtime credentials. It signs requests with HMAC-SHA256, stores the returned payment-link ID and external transaction ID, verifies the signed callback, matches both IDs to a stored order and records a provider-confirmed sale only after a successful callback. Repeated callbacks and duplicate payment references do not create duplicate sale events.

Credentials are environment-only: IK_APPID, IK_APPSECRET, IK_ENTITY_ID, IK_MODE, GROWTH_PUBLIC_BASE_URL, and GROWTH_ADMIN_TOKEN. The callback URL must be registered exactly as https://<host>/api/payments/ikhokha/callback. Never put the application secret in source control, browser JavaScript, chat, logs or screenshots.

## Public proof
The public proof endpoint returns only owner-confirmed sales with explicit public consent and a supplied message. A provider-confirmed payment does not itself grant permission to publish customer activity.

## Durable storage preparation

An additive PostgreSQL schema is provided at `db/001_growth_engine.sql` for payment orders, revenue events, leads and audit records. It includes payment-reference uniqueness constraints, provider status constraints, timestamps and operational indexes. It is a migration artifact only: the current server still reads and writes JSON files in `GROWTH_DATA_DIR`. Do not describe PostgreSQL persistence as active until a runtime adapter is implemented, the migration is applied to the owned database, and read/write plus recovery tests pass. Apply the migration only to a dedicated database/schema after backup; configure least-privilege access and tenant isolation before shared deployment.

## Not yet production accepted
- Payment secrets and merchant approval have not been supplied/configured in the owned runtime.
- No live payment request or controlled test transaction has been sent.
- Durable database, audit retention, backups, payment reconciliation and failure alerting remain to be integrated and verified.
- Paid order fulfilment (digital delivery, subscriptions, ticket access or merchandise dispatch) still requires product-specific handlers and acceptance tests.
- No public notification widget, live checkout, DNS change or production deployment has been activated.
