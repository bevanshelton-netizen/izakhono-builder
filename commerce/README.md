# IZAKHONO Autonomous Commerce Network

Status: **FOUNDATION / NOT LIVE**

Owner: IZAKHONO Africa (Pty) Ltd  
Markets: South Africa and international  
Operating model: five separately branded storefronts, centrally monitored  
Payments: iKhokha only  
Infrastructure policy: IZAKHONO-owned first; reversible external fallback only when owner infrastructure is unavailable and the owner has approved the fallback.

## Stores

1. IZAKHONO STYLE — apparel, footwear and accessories
2. IZAKHONO HOME — home, kitchen and living
3. IZAKHONO BEAUTY — beauty and personal-care accessories
4. IZAKHONO TECH — consumer electronics and gadgets
5. IZAKHONO LIFESTYLE — gifts, travel and everyday products

These are working identities. Domain registration, trademark clearance and final brand approval are separate gates.

## Target architecture

- Five isolated storefront identities and catalogues.
- Shared owner-controlled commerce control plane.
- Per-store iKhokha gateway credentials, held only in server-side secrets.
- Supplier adapters with explicit lifecycle and capabilities.
- Product, price and inventory synchronisation.
- Payment-confirmed order intake; idempotent fulfilment orchestration.
- Supplier order acknowledgement, shipment tracking, exception queue and customer notifications.
- Shared reporting with per-store ledger separation.
- SHELTON FORTRESS security events and audit trail.

## Critical operating rules

- Never fulfil an order solely because a checkout page was reached.
- Verify the iKhokha payment result server-side before releasing an order.
- Never mark a supplier order accepted, shipped or delivered without an upstream reference or carrier evidence.
- Do not promise automatic fulfilment for suppliers without verified API or platform integration.
- Supplier integrations default to `manual` until identity, contract, API access, payment terms, stock accuracy and test orders are verified.
- Do not store payment card data.
- Never put iKhokha keys, supplier credentials or admin secrets in browser code or source control.
- Each store has independent commercial reporting, customer terms, refunds and supplier attribution.
- Keep a manual exception queue for stockouts, payment ambiguity, supplier failures, refunds and chargebacks.
- No public launch until the release gates below pass.

## Payment and currency

iKhokha is the only permitted payment provider. WooCommerce is the initial candidate because iKhokha publishes an official WooCommerce plugin. International-card acceptance and settlement must be confirmed on the merchant account before international checkout is enabled. Initial display and accounting currency is ZAR; no multi-currency checkout is assumed.

## Minimal-cost supplier strategy

- Prefer suppliers with no monthly platform fee, no minimum stock purchase and per-order fulfilment.
- Use local South African suppliers for domestic orders when they provide verified direct-to-customer shipping or a documented API.
- Evaluate international suppliers for cross-border product ranges and destinations, including CJdropshipping, only after test orders, shipping-time evidence, return terms, customs treatment and API credentials are reviewed.
- A wholesaler or 3PL is not automatically a dropship supplier. Verify who owns stock, who accepts the order, who packs, who dispatches and who handles returns.
- Do not onboard a supplier whose only supported payment gateway conflicts with the iKhokha-only directive.

## Release gates

1. Owner-hosted runtime is online and health-checked.
2. Storefronts and admin/control plane have authentication and role separation.
3. Product catalogue contains only supplier-approved SKUs with current landed costs and shipping terms.
4. iKhokha credentials are configured privately for each production merchant/store as required.
5. Test-mode payment succeeds and the server verifies the authoritative payment result.
6. Duplicate webhook/order events are idempotent.
7. Supplier sandbox or controlled low-value test order succeeds.
8. Stock decrement, cancellation, refund and failed fulfilment paths are tested.
9. Tracking and customer notifications are verified end-to-end.
10. Security review, backups, restore test, monitoring and rollback are complete.
11. Owner confirms public DNS/TLS and live trading approval.

## Deployment status

The owner laptop/NODE01 host was found enrolled but offline during the initial infrastructure check. No owner-hosted deployment can be claimed until it reconnects and the health checks pass. Existing Vercel commerce project is a fallback candidate only; it is currently SSO-protected and is not treated as a public store.

## Next build tranche

- Implement the shared commerce control plane and store registry.
- Implement iKhokha payment adapter and signed/authoritative payment verification.
- Implement supplier adapter contract and supplier qualification workflow.
- Build five independent storefront front ends from shared components.
- Add order, fulfilment, tracking, refund and reconciliation workflows.
