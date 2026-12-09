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
- Payment ledger supports iKhokha or bank transfer, but marks an invoice paid only after an owner confirms the merchant/bank statement and supplies a unique provider reference.
- Append-only audit events.

## Payment and fee protection boundaries

The platform does **not** take custody of the buyer's purchase price. Buyer and seller settle the underlying sale directly. IZAKHONO separately invoices its agreed brokerage fee.

No iKhokha API or checkout has been activated in this build. The payment integration must remain in a manual reconciliation state until the official iKhokha merchant API, dynamic payment request, signed webhook validation and settlement matching have been implemented and tested. `IKHOKHA_PAYMENT_URL` is an optional configured URL only; a static generic link must not be used as proof of payment or as a transaction-specific checkout. To enable dynamic iKhokha checkout, implement and test the current official iKhokha API flow and webhook signature verification with merchant credentials stored as Worker secrets. Until then, payment reconciliation is manual against cleared merchant/bank statements.

Commission protection requires actual signed agreements. Document references alone are not e-signatures or legal advice. The owner must review the mandate, fee payer, percentage, trigger, non-circumvention wording, dispute venue and tax treatment with South African counsel before releasing buyer/seller contact details. No automatic contract signing, bid submission, credit offer, financing promise or binding commitment is made.

## Run locally

1. Create a Cloudflare D1 database owned by IZAKHONO and apply `migrations/0001_dealmaker.sql`.
2. Configure a Worker with D1 binding `DB`, static assets directory `public`, and secrets/vars:
   - `DEALMAKER_ADMIN_KEY` (secret; long random value)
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
- `POST /api/admin/invoices/:id/record-payment`
- `POST /api/admin/sources`

Scheduled discovery runs every six hours once a Worker Cron Trigger is configured. Only feed items are imported, never treated as verified stock or an authorised seller. A human owner must verify supplier, product, availability, price, buyer capacity and deal terms.

## Compliance hold\n\nThe R100,000 high-value goods threshold can engage FIC Act Schedule 1 item 20 for businesses that carry on dealing in high-value goods and receive qualifying payment. The exact application to a commission-only intermediary depends on the actual activity and payment flow; do not assume brokerage is exempt. The platform blocks deal creation and introductions until the owner has documented legal/compliance clearance and deliberately enables the environment flag. FIC guidance: https://www.fic.gov.za/accountable-institut/high-value-goods-dealers/\n\n## Deployment status

Source scaffold only. No D1 database, production secrets, iKhokha API credentials, cron trigger, DNS route or production deployment are included or claimed. Deployment must wait until the owned IZAKHONO environment and payment credentials are verified.
