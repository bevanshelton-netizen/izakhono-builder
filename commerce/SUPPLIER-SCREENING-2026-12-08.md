# Supplier Screening — 8 December 2026

Status: preliminary desktop research only. No supplier is approved, contracted or active. All claims below require commercial confirmation and controlled sample orders.

## International candidate

### CJdropshipping — strongest technical candidate; not yet approved

CJ publishes a documented API covering token authentication, product/stock queries, order creation, supplier-balance payment and tracking. Its documented order workflow is: create order → add to cart → confirm cart → generate parent order/payment ID → pay from CJ account balance → query order/tracking. CJ's own logistics mode can ship direct to the customer when the correct logistics option is supplied. API calls are rate-limited (documentation states one call per second for standard endpoints).

Important operating limitation: automated supplier payment uses the CJ account balance. The customer still pays IZAKHONO through iKhokha, but the supplier balance is a separate working-capital float. CJ does not provide automatic supplier-wallet funding through the iKhokha checkout. The system must stop and raise an exception when the balance is below the required amount; it must never make a supplier payment without verified customer payment and sufficient balance.

Technical implementation has been added to the repository as a guarded CJ API adapter. It requires:
- CJ API key and server-side token handling;
- account/warehouse and shipping-origin confirmation;
- selected logistics method per destination;
- durable idempotency store;
- verified iKhokha payment before supplier order creation;
- explicit automatic supplier-balance payment enablement;
- minimum supplier balance reserve;
- sandbox and low-value live test orders;
- tracking and refund/after-sales process.

Before approval:
- confirm account fees, product costs, per-order fees and supplier payment terms;
- confirm which warehouses serve South Africa and each intended launch country;
- obtain current landed-cost quotes including freight, customs duties, VAT and returns;
- confirm product restrictions, warranty and return address;
- run controlled sample orders to South Africa and each intended international region;
- confirm CJ wallet funding and minimum float.

Sources:
- https://developers.cjdropshipping.com/en/api/start/development.html
- https://developers.cjdropshipping.com/en/api/api2/api/auth.html
- https://developers.cjdropshipping.com/en/api/api2/api/shopping.html
- https://developers.cjdropshipping.com/en/api/api2/api/logistic.html
- https://developers.cjdropshipping.com/en/api/start/Orders-Synchronization-Processing.html

## South African direct-ship candidates — not approved

### Minglai Wholesalers — promising local direct-ship candidate

Public information describes product-level dropshipping eligibility, direct fulfilment by Minglai and a R50 standard service fee per order. Its website currently states that international shipping is not yet available. This makes it a possible South African-only source for eligible products, not the international network. Verify live stock, API access, supported products, courier destinations, delivery promises, return handling and fee schedule before onboarding.

Sources:
- https://www.minglaiwholesalers.com/dropshipping
- https://www.minglaiwholesalers.com/

### Threeni — API-capable retail partner candidate

Its retail-partner page advertises single-unit orders, direct shipment to the consumer, tracking through a retail API, no minimum order quantity and a per-unit retail-partner model. Public material does not yet establish the complete destination-country matrix, iKhokha-compatible supplier settlement, or unattended API order/payment workflow. Treat as a candidate for technical due diligence, not approved.

Source:
- https://www.threeni.com/retail-partners

### Dropside — local supplier marketplace lead

Its supplier page advertises no supplier subscription, no setup fee and direct payment from reseller to supplier before dispatch. It supports catalogue upload and suppliers shipping to customers, but public material does not establish a fully automated reseller API. Useful for supplier discovery and possible manual/semi-automated pilots only.

Source:
- https://dropside.co.za/suppliers/index.html

### BIGBRANDS — supplier-network lead, not an automation provider

Its supplier page invites local suppliers and dropshippers and advertises no supplier registration fee or monthly supplier subscription. It explicitly says automated integrations are not yet promised as live. This may be useful for sourcing local merchants, but it is not a proven autonomous fulfilment layer.

Source:
- https://bigbrands.co.za/suppliers

## South African fulfilment partners — not pure dropship approvals

A 3PL can receive stock, pick, pack and dispatch it; that is not automatically stockless dropshipping. These are potential logistics partners if local stock is held in a third-party warehouse or suppliers deliver stock into a fulfilment centre.

- ACE ONLINE SA — Johannesburg wholesaler/electronics store that advertises a dropshipping model. Verify the exact SKU catalogue, API, blind-shipping and return terms.
- JLog — advertises a WooCommerce API with 350+ endpoints and two models: stock held at its warehouse, or supplier stock sent to JLog before last-mile dispatch. This is a potential local fulfilment layer, but the zero-stock supplier-to-JLog model may extend delivery times and needs working-capital review.
- Incomati Warehousing & Distribution — Germiston warehousing and fulfilment lead.
- ideliver eCommerce Fulfillment — Sandton e-commerce fulfilment lead.
- Sort Fulfilment — Midrand 3PL/e-commerce fulfilment lead.
- Suppliers Direct — Randburg supplier marketplace lead.

Sources:
- https://jlog.co.za/drop-shipping-south-africa/
- https://www.aceonline.co.za/
- https://www.incomati.co.za/

## Excluded under the current payment and minimum-cost rules

### AfriDropshipping — exclude from current payment architecture

Its public pricing advertises paid monthly plans. Its own shop uses PayFast and its automatic fulfilment wallet is topped up through PayFast. This conflicts with the iKhokha-only customer-payment directive and minimum-cost strategy. Do not connect it or create a paid account under the current policy unless a future verified iKhokha-compatible arrangement is documented and explicitly approved.

Sources:
- https://afridropshipping.com/pricing
- https://afridropshipping.com/features/automatic-fulfilment
- https://afridropshipping.com/terms

### DSautomated — exclude pending gateway compatibility

Its public site advertises local suppliers, automated order routing, courier tracking and PayFast in its example workflow. No verified iKhokha compatibility was found in the reviewed public material. Do not onboard or pay until iKhokha compatibility, legal identity, fees, supplier roster, contract, APIs and sample orders are independently verified.

Sources:
- https://www.dsautomated.co.za/
- https://www.dsautomated.com/

## Payment and working-capital rule

Customer payments remain iKhokha only. Supplier payments are a separate operational flow and may use a supplier balance or supplier-approved settlement method, but no customer-facing checkout may route through PayFast, Stripe, Yoco, Ozow or another provider.

For true unattended fulfilment, the supplier must support a verified API and a funding mechanism that does not require manual payment on every order. A pre-funded supplier balance or agreed credit terms may be needed. The balance must have low-funds alerts, reconciliation and a minimum reserve. If it is not funded, the order must remain in an exception queue; do not pretend fulfilment is autonomous.

## Current recommendation

1. Use WooCommerce + the official iKhokha plugin as the storefront/payment baseline, subject to confirming the correct iKhokha merchant setup for all five stores.
2. Evaluate CJdropshipping first for international products; use its sandbox and API adapter before any live supplier payment.
3. Evaluate Minglai and Threeni for eligible local product lines, with Dropside as a supplier-discovery channel.
4. Evaluate JLog only if the business accepts a third-party-held local stock model and its actual API/service costs make sense.
5. Keep AfriDropshipping and DSautomated out of the production stack under the iKhokha-only rule.
6. Do not activate any supplier until legal, commercial, technical and sample-order checks pass.
