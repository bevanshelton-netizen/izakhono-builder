# Commerce Network Build and Release Status — 8 December 2026

## Built

- Five independent store identities and branded storefront shell.
- Five distinct brand themes and hostnames configured in source.
- Store registry and verified-product catalogue contract.
- Private Postgres schema `commerce` provisioned in the existing IZAKHONO WebStart Supabase project.
- Eight tables created: storefronts, suppliers, products, leads, orders, order_items, fulfilment_events and audit_events.
- RLS enabled on all eight tables.
- Verified database privileges: anon and authenticated have no SELECT privileges on any commerce table; service_role has backend SELECT access.
- Checkout safety constraints restrict the customer payment provider to iKhokha.
- Supplier lifecycle, order lifecycle and fulfilment audit policy documented.
- Storefront test suite and GitHub Actions workflow added to the development branch.
- Existing I-Pay iKhokha adapter selected for reuse; no second payment integration created.

## Not live / release blockers

1. **Storefront hosting:** the owner NODE01 laptop/host was enrolled but offline during this session. No owned-host deployment was possible.
2. **API deployment:** the Supabase WebStart project rejected deployment of a new Edge Function because the project has reached its maximum Edge Function count. No existing production function was overwritten or removed. The commerce API source is committed and ready for deployment after safe capacity is made available.
3. **Payment activation:** no verified I-Pay merchant account connection, store merchant mapping or production credentials have been configured for these five stores. The iKhokha live activation gate must not be bypassed.
4. **Suppliers:** CJdropshipping remains a candidate, not a verified supplier. Local direct-ship suppliers remain to be qualified. No supplier API credentials, commercial terms or sample orders have been verified.
5. **Products:** no sellable products are loaded. This is intentional; publishing products without supplier, stock, landed-cost, shipping and returns evidence would be unsafe.
6. **Domains:** five subdomains are proposed in the registry but DNS ownership, delegation and TLS are not verified.
7. **Operational acceptance:** no real payment, supplier order, shipment, refund, tracking or customer-notification test has passed.

## Safety posture

- All five storefronts default to checkout disabled.
- The database contains no product or supplier records yet.
- No order can be released to a supplier.
- Customer payment method is constrained to iKhokha only.
- No card data or provider secrets are stored in the storefront.
- No public-live, revenue-ready or autonomous-fulfilment claim is permitted until the blockers above are cleared and end-to-end evidence is recorded.

## Next execution sequence

1. Reconnect and inspect owner infrastructure; deploy the storefront to IZAKHONO HOST first.
2. Resolve Edge Function capacity without deleting or replacing any active production function; deploy and test the commerce API.
3. Qualify at least one supplier for each store, beginning with a controlled CJdropshipping evaluation for international products and verified local direct-ship suppliers for South Africa.
4. Import approved products with real landed costs, stock checks, shipping and return terms.
5. Configure each store's I-Pay merchant mapping and iKhokha server-side credentials using secure secret management.
6. Run payment and fulfilment test orders in South Africa and selected international destinations.
7. Verify settlement reconciliation, refund, cancellation, stockout, supplier failure, tracking and notification paths.
8. Complete DNS/TLS, backup/restore, monitoring, FORTRESS review and public acceptance.
9. Activate each shop individually only after its own release gates pass.
