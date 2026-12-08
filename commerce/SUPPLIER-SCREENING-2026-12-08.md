# Supplier Screening — 8 December 2026

Status: preliminary desktop research only. No supplier is approved, contracted or active.

## International candidate

### CJdropshipping — candidate, not verified

Official WooCommerce integration describes product import, product connections, automatic order import/fulfilment and tracking. This is the strongest technical candidate for the international range at this stage.

Before approval:
- confirm account fees, per-order costs and supplier payment method;
- confirm which destinations and warehouses serve South Africa and the other launch countries;
- obtain current landed-cost quotes including freight, duties, VAT and returns;
- verify supplier wallet or payment automation and how it can be funded without violating the iKhokha-only customer-payment rule;
- run controlled sample orders to South Africa and each intended international region;
- verify prohibited/restricted products and warranty/returns process.

Sources:
- https://www.cjdropshipping.com/overview
- https://www.cjdropshipping.com/integrations/woocommerce

## South African platform candidates — not approved

### AfriDropshipping — exclude from current payment architecture

Its public pricing currently advertises paid monthly plans (Starter R299/month, Growth R499/month, Pro R899/month). Its own shop uses PayFast; its automatic fulfilment wallet is topped up through PayFast. This conflicts with the user's iKhokha-only payment directive and minimum-cost strategy. Do not connect it or create an account under the current policy unless a future verified iKhokha-compatible arrangement is documented and explicitly approved.

Sources:
- https://afridropshipping.com/pricing
- https://afridropshipping.com/features/automatic-fulfilment
- https://afridropshipping.com/terms

### DSautomated — exclude pending gateway compatibility

Its public site advertises local suppliers, automated order routing, courier tracking and PayFast in its example workflow. No verified iKhokha compatibility was found in the reviewed public material. Do not onboard or pay until iKhokha compatibility, legal identity, fees, supplier roster, contract, APIs and sample orders are independently verified.

Sources:
- https://www.dsautomated.co.za/
- https://www.dsautomated.com/

### BIGBRANDS — supplier-network lead, not an automation provider

Its supplier page invites local suppliers and dropshippers and advertises no supplier registration fee or monthly supplier subscription. It explicitly says automated integrations are not yet promised as live. This may be useful for sourcing local merchants, but it is not a proven autonomous fulfilment layer.

Source:
- https://bigbrands.co.za/suppliers

## Local fulfilment research leads — not dropship supplier approvals

These businesses appear in local search as wholesalers or third-party logistics/fulfilment providers. A 3PL can pack and dispatch stock but does not necessarily provide stockless dropshipping or product sourcing. Do not treat any of them as a supplier until the exact service, API, costs, insurance, service levels and contract are confirmed.

- ACE ONLINE SA — wholesaler / electronics store, Crown Mines, Johannesburg.
- Incomati Warehousing & Distribution — warehousing and distribution, Germiston.
- ideliver eCommerce Fulfillment — e-commerce fulfilment, Sandton/Johannesburg.
- Sort Fulfilment — 3PL and e-commerce fulfilment, Midrand.
- Suppliers Direct — online supplier/wholesale marketplace, Randburg.

## Payment rule

Customer payments remain iKhokha only. The supplier's own payment collection method is a separate operational issue, but no customer-facing checkout may route through PayFast, Stripe, Yoco, Ozow or another provider. For true unattended fulfilment, the supplier must support a verified API and an agreed funding mechanism (e.g. supplier credit terms or a pre-funded balance). The balance must have low-funds alerts and reconciliation; the system must never claim zero-touch if manual wallet replenishment is still required.

## Current recommendation

1. Use WooCommerce + the official iKhokha plugin as the common storefront/payment baseline.
2. Evaluate CJdropshipping as the first international supplier adapter.
3. Source local direct-ship suppliers individually; use BIGBRANDS only as a lead for supplier discovery.
4. Keep AfriDropshipping and DSautomated out of the production payment/fulfilment stack under the current iKhokha-only rule.
5. Do not activate any supplier until legal, commercial, technical and sample-order checks pass.
