# Supplier Qualification and Fulfilment Policy

## Supplier onboarding checklist

A supplier remains a candidate until all applicable checks are complete:

1. Legal identity, registration, physical operating address and accountable contact.
2. Product provenance, brand authorisation and product safety/compliance documents.
3. Written wholesale/drop-ship agreement, prices, payment terms and responsibility matrix.
4. Confirmed destinations, shipping rates, handling times, delivery estimates and customs responsibilities.
5. Live stock and price accuracy; frequency and method of synchronisation.
6. Direct-to-customer packing and dispatch capability; neutral or approved packaging.
7. Returns, damaged goods, warranty, cancellation and refund process.
8. API/platform integration documentation and credentials, if automation is claimed.
9. At least one controlled test order per relevant destination and shipping method.
10. Documented support escalation and service-level expectations.

## Supplier lifecycle

`planned → identity_verified → commercially_approved → api_verified → test_order_passed → active`

A failed check moves the supplier to `suspended` or back to a review state. Listing a supplier in a registry does not mean the supplier is approved.

## Order lifecycle

`checkout_pending → payment_verified → supplier_queued → supplier_accepted → dispatched → delivered`

Exception states: `payment_review`, `stockout`, `supplier_rejected`, `dispatch_delayed`, `delivery_exception`, `cancelled`, `refund_pending`, `refunded`.

Only an authoritative iKhokha payment confirmation can move an order to `payment_verified`. A browser redirect, screenshot, customer email or client-side callback is not sufficient.

## Automation controls

- Verify payment status on the server.
- Use idempotency keys for checkout, payment events and supplier order creation.
- Check stock and landed cost immediately before supplier submission.
- Record supplier order reference and raw response metadata, excluding secrets.
- Retry only safe, idempotent operations with bounded backoff.
- Route uncertain outcomes to a human exception queue; do not duplicate supplier orders.
- Reconcile iKhokha settlements against paid orders and refunds.
- Notify customers only from verified order and carrier states.

## Financial safety

Dropshipping still requires working capital. Supplier charges may fall due before iKhokha payouts reach the registered bank account. Before enabling automatic supplier payments, calculate the cash-flow gap, payout schedule, supplier credit terms, refunds and chargeback exposure. Do not spend expected but unsettled proceeds twice.

## Cross-border controls

For each destination, verify product restrictions, customs classification, import VAT/duties, delivery estimates, return address and consumer-law obligations. International card acceptance does not by itself establish international shipping, foreign-currency settlement or tax compliance.

## Launch rule

No store may accept live orders until the payment, supplier, fulfilment, refund, customer support, security and owner-hosting release gates are evidenced.
