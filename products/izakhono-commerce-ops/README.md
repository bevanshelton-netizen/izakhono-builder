# IZAKHONO COMMERCE CONTROL ROOM

A provider-neutral, fail-closed operations toolkit for IZAKHONO COMMERCE LIVE.

## Run
Requires Node.js 20+; no third-party packages.

```bash
node products/izakhono-commerce-ops/cli.mjs self-test
node products/izakhono-commerce-ops/cli.mjs audit path/to/commerce-snapshot.json
```

The audit prints a JSON report and exits non-zero when blockers are found.

## Snapshot contract
Optional arrays: `merchants`, `products`, `orders`, `payment_evidence`, `commissions`. See field-level requirements below:
- Merchants: `id`, `status`, `identity_verified`, `payout_profile_verified`, `terms_accepted`
- Products: `id`, `merchant_id`, `sku`, `status`, `price_minor`, `currency`, `stock_on_hand`
- Orders: `id`, `status`, `currency`, `total_minor`, `payment_evidence_id`, `fulfilment_status`
- Payment evidence: `id`, `order_id`, `provider_event_id`, `status`, `amount_minor`, `currency`, `signature_verified`
- Commissions: `id`, `order_id`, `status`, `rate_bps`, `attributed`, `delivered`, `refund_window_closed`, `refunded`, `chargeback`

## Safety invariants
- Active merchants require verified identity, verified payout profile and accepted terms.
- Published listings require a fully verified merchant, SKU, positive integer price, known non-negative stock and ISO-style currency code.
- An order is considered paid only with matching signed/verified provider evidence (order ID, amount and currency). Browser redirects/client claims are not payment proof.
- Fulfilment cannot proceed without verified payment.
- Affiliate commissions stay held until attribution, delivery and refund-window closure are confirmed, with no refund or chargeback.
- Duplicate provider event IDs are blocking exceptions.
- Unknown or missing evidence is never treated as success.

This tool is snapshot-only: it does not call iKhokha, IZAKHONO PAY, a database, carrier, email or production system. It does not write data or release money.

## Production gates
Authenticated server-side adapters, tenant isolation, idempotency, append-only payment evidence, signed webhook verification, audit logging, backup/restore and end-to-end tests are required before live integration. Never commit provider secrets. Keep checkout and settlement disabled until merchant credentials and sandbox-to-production evidence are verified.
