# IZAKHONO FIELD

**Field sales and distribution operations — owned by IZAKHONO.**

IZAKHONO FIELD is the field execution product for manufacturers, wholesalers, distributors, retailers and service businesses. It turns customer visits into a connected commercial workflow: plan, visit, advise, quote, capture an order, follow up, fulfil and learn.

It is an original IZAKHONO product. Skynamo's public field-sales positioning was used only as market research; no Skynamo code, visual assets, copy, customer data or proprietary implementation is used.

## Product advantage

- **Offline-first field work:** catalogue snapshots, customer context, visit notes and order drafts can be captured without a live connection and synchronised later.
- **Commercially safe order capture:** quantities and prices are validated; stale stock/pricing snapshots or stock shortfalls flag an order for review instead of silently promising availability.
- **Visit-to-cash workflow:** visits connect to follow-ups, quotations, orders, fulfilment, invoices and payment status through replaceable IZAKHONO adapters.
- **Territory intelligence:** reps can sequence planned customer visits using local distance calculations; a routing provider can later improve travel-time estimates.
- **Customer memory:** authorised reps see relevant customer history, product catalogue, agreed pricing, previous orders and open actions.
- **Manager command centre:** visit coverage, order value, follow-up discipline, territory gaps and rep workload.
- **Industry templates:** food and beverage, building and hardware, beauty and cosmetics, apparel/PPE, industrial supply, education and services.
- **Portfolio boundaries:** each legal entity and platform has isolated customer, pricing, stock and order data.

## Capability map

| Capability | First implementation | Production integration |
|---|---|---|
| Customer book | Customer IDs, contacts, addresses, visit priority | IZAKHONO CRM adapter |
| Product catalogue | SKU, description, unit, price snapshot | Product/ERP adapter |
| Stock visibility | Timestamped stock snapshot and review flags | Warehouse/ERP adapter |
| Visit planning | Deterministic nearest-next route sequence | Maps/traffic adapter |
| Visit execution | Check-in/out, outcome, notes, follow-up | CRM activity adapter |
| Order capture | Validated offline-capable order draft | Order/ERP adapter |
| Offline sync | Idempotent event acceptance | Authenticated sync API + durable queue |
| Manager reporting | Coverage, order value, overdue follow-ups | Portfolio analytics |
| Customer service | History, returns and service requests | CRM/support adapter |

## Domain package

The first implementation includes the domain package, mobile PWA, authenticated HTTP API and a shared PostgreSQL adapter:

- `src/field-operations.mjs` — route sequencing, order validation, visit events, idempotent offline sync and manager summaries.
- `src/server.mjs` — FIELD API, FORTRESS browser-session bridge and role/scope enforcement.
- `src/postgrest-store.mjs` — server-only tenant-scoped PostgreSQL persistence through IZAKHONO's existing database project.
- `db/migrations/0001_field_tenant_store.sql` — reproducible schema for events, territories and product snapshots.
- `test/` — domain, API and PostgREST adapter acceptance tests.
- `npm test` — runs the domain and API acceptance suite.

Run locally:

```bash
cd products/izakhono-field
npm test
```

## Security, privacy and governance

- Every persisted FIELD record is scoped to `tenant_id`, `entity_id` and `platform_id`; tenant scope is enforced server-side, never by UI filtering alone.
- Authentication and authorisation must integrate with IZAKHONO ONE / the approved identity boundary. This domain package is not an authentication server.
- GPS is optional and purpose-limited to an authorised visit check-in, navigation or customer-location workflow. No continuous background tracking, hidden location collection or employee profiling.
- Location collection must be disclosed, permissioned, minimised and governed by retention controls.
- Offline payloads must be encrypted at rest on the device; tokens and secrets must never be stored in plaintext.
- Prices, discounts, credit terms, stock overrides, refunds and order submission require role-based permissions and an audit trail.
- An offline order is a **draft / pending validation**, not a confirmed ERP order. The customer must not be promised stock or delivery until the authoritative system accepts it.
- Conflicts are surfaced for human resolution. The system must not silently overwrite a newer server record.
- External ERP, mapping, messaging and payment services are adapters, not product dependencies.

## Delivery boundary

The domain package, PWA, HTTP API, PostgreSQL schema and tenant-scoped persistence adapter are implemented. The database migration is applied in the IZAKHONO PostgreSQL project with RLS enabled and forced and no browser-facing table policies. The FIELD acceptance workflow passes.

This does **not** yet claim a live public service, completed production login, encrypted offline payloads, live ERP/order submission, live stock, or road-routing provider. Production runtime must be configured with `FIELD_STORAGE_DRIVER=postgres`, server-only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and a verified FORTRESS endpoint plus protected `FIELD_IDENTITY_MAP`. The app must then pass end-to-end sign-in, tenant-isolation, offline replay, and HTTPS deployment checks before it is called deployed.
