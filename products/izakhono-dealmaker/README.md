# IZAKHONO DEALMAKER

Brokerage-first, high-ticket B2B matching platform. South Africa first, then international. Minimum deal size: ZAR 100,000. No inventory ownership or stock financing.

## What this first platform slice includes

- Public supplier and buyer registration with explicit versioned privacy consent and one-time bearer tokens (only token hashes are stored).
- Supplier product listings and buyer sourcing demands; both require verified accounts.
- Public catalogue exposes active listings only and never exposes supplier/buyer private contact details.
- Scheduled RSS/Atom discovery adapter. It only fetches HTTPS feeds from hostnames explicitly configured in `ALLOWED_DISCOVERY_HOSTS`; discovered items enter manual review and are never published automatically.
- Category/country/budget match engine with explainable scores.
- Owner-only queue and verification controls.
- Deal creation requires signed seller commission mandate and buyer introduction/fee acknowledgement references, plus owner confirmation that both signed documents were checked.
- Deal creation and introductions are hard-locked unless the owner sets `DEALMAKER_COMPLIANCE_APPROVED=true` after obtaining documented legal/compliance clearance.
- Commission is calculated from the actual recorded sale value and invoiced only after a deal is marked won.
- Owner payment-link centre creates a unique iKhokha Pay Link for an invoice, deposit, product, service or other item using the official signed iK Pay API. Each request has a unique external transaction ID and an auditable ledger entry.
- iKhokha callbacks are accepted only after HMAC-SHA256 signature and merchant App ID validation, then matched to the exact stored paylink ID and external transaction ID. A successful callback moves the request only to `PAYMENT_REPORTED`; it does not mark the invoice paid.
- Commission invoices are marked paid only after an owner verifies the cleared iKhokha merchant settlement statement, the exact invoice amount, and the matching signed callback/reference. Bank transfers still require owner verification of cleared bank-statement evidence.
- Append-only audit events.

## Payment and fee protection boundaries

The platform does **not** take custody of the buyer's purchase price. Buyer and seller settle the underlying sale directly. IZAKHONO separately invoices its agreed brokerage fee.

Dynamic iKhokha link creation is implemented in `src/ikhokha.mjs`, with migration `migrations/0002_ikhokha_payment_links.sql`. It calls the official iK Pay API, signs requests with HMAC-SHA256, stores each returned unique link and transaction ID, and validates the signed callback. A callback is an authenticated payment result, not proof of merchant settlement; commission invoices remain unpaid until the owner verifies the provider's status and reconciles the matching amount and reference against the cleared merchant settlement statement. Never treat a customer redirect, screenshot or callback alone as settlement evidence. Do not expose API secrets in browser code, Git, screenshots or chat.

Commission protection requires actual signed agreements. Document references alone are not e-signatures or legal advice. The owner must review the mandate, fee payer, percentage, trigger, non-circumvention wording, dispute venue and tax treatment with South African counsel before releasing buyer/seller contact details. No automatic contract signing, bid submission, credit offer, financing promise or binding commitment is made.

## Run locally

1. Create a Cloudflare D1 database owned by IZAKHONO and apply `migrations/0001_dealmaker.sql`.
2. Apply migrations in order: `0001_dealmaker.sql`, `0002_ikhokha_payment_links.sql`, then `0003_ikhokha_status_verification.sql`.
3. Configure a Worker with D1 binding `DB`, static assets directory `public`, and secrets/vars:
   - `DEALMAKER_ADMIN_KEY` (secret; long random value)
   - `IKHOKHA_APP_ID` (secret; iKhokha Application Key / App ID)
   - `IKHOKHA_APP_SECRET` (secret; iKhokha Application Secret)
   - `IKHOKHA_ENTITY_ID` (optional override only if iKhokha gives a distinct entity ID; otherwise the API Application ID is used)
   - `IKHOKHA_MODE` (`test` during testing; `live` only after approval)
   - `DEALMAKER_PUBLIC_URL` (canonical HTTPS public origin; callback URL is derived as `/api/ikhokha/callback`)
   - `ALLOWED_DISCOVERY_HOSTS` (comma-separated exact hostnames for approved public RSS/Atom feeds)
   - `DEALMAKER_COMPLIANCE_APPROVED` (keep unset/false until South African counsel confirms the applicable FIC/FICA, consumer, tax and brokerage requirements and the required controls are in place)
   - optional `IKHOKHA_PAYMENT_URL` (only after confirming it is a suitable merchant payment destination; not proof of payment)
3. Install Wrangler in the owner-controlled development environment and run `wrangler dev`.
4. Set Cloudflare edge rate limits/WAF for public registration endpoints before public launch.
5. Verify D1 backups, restore procedure, admin authentication, audit events and privacy notices.

## API

Public:
- `POST /api/public/suppliers`
- `POST /api/public/buyers`
- `POST /api/public/listings` (verified supplier bearer token)
- `POST /api/public/demands` (verified buyer bearer token)
- `GET /api/catalog`

Owner-only (`x-dealmaker-admin-key`):
- `GET /api/admin/queue`
- `POST /api/admin/suppliers/verify`
- `POST /api/admin/buyers/verify`
- `POST /api/admin/listings/activate`
- `POST /api/admin/match`
- `POST /api/admin/deals`
- `POST /api/admin/deals/:id/introduce`
- `POST /api/admin/deals/:id/won`
- `POST /api/admin/invoices/:id/record-payment` (iKhokha requires a matching signed success callback and owner-verified cleared settlement)
- `POST /api/admin/payment-links` (create a unique iKhokha link for an item/deal; optional `invoice_id`)
- `POST /api/admin/payment-links/:id/verify` (query iKhokha's authoritative payment-status endpoint; verifies paylink ID and exact amount)
- `GET /api/admin/payment-links` (owner payment-link ledger)
- `POST /api/ikhokha/callback` (public endpoint; validates iKhokha HMAC signature)
- `POST /api/admin/sources`

Scheduled discovery runs every six hours once a Worker Cron Trigger is configured. Only feed items are imported, never treated as verified stock or an authorised seller. A human owner must verify supplier, product, availability, price, buyer capacity and deal terms.

## Compliance hold

The R100,000 high-value goods threshold can engage FIC Act Schedule 1 item 20 for businesses that carry on dealing in high-value goods and receive qualifying payment. The exact application to a commission-only intermediary depends on the actual activity and payment flow; do not assume brokerage is exempt. The platform blocks deal creation and introductions until the owner has documented legal/compliance clearance and deliberately enables the environment flag. FIC guidance: https://www.fic.gov.za/accountable-institut/high-value-goods-dealers/

## Deployment status

Source changes are committed to the draft feature PR. No D1 migration has been applied, no production secrets or iKhokha credentials have been configured, no merchant test has been completed, and no cron trigger, DNS route or production deployment is claimed. Deployment must wait until the owned IZAKHONO environment and payment credentials are verified.
