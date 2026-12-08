# IZAKHONO Commerce Network

A shared storefront application for five separately branded shops. Each brand is routed by its own hostname or explicit store query; product catalogues, policies and checkout readiness remain store-scoped.

## Storefronts

- IZAKHONO STYLE — fashion and accessories
- IZAKHONO HOME — home and living
- IZAKHONO BEAUTY — beauty and personal-care accessories
- IZAKHONO TECH — electronics and gadgets
- IZAKHONO LIFESTYLE — gifts, travel and everyday products

## Local preview

Serve this directory with any static HTTP server and open:
- `/?store=style`
- `/?store=home`
- `/?store=beauty`
- `/?store=tech`
- `/?store=lifestyle`

On the production host, the five configured hostnames select their matching store automatically. DNS and TLS for these hostnames have not yet been verified.

## Readiness behavior

The initial catalogues intentionally contain no sellable SKUs. A product becomes visible and purchasable only after supplier identity, product provenance, stock, landed cost, shipping, returns and sample-order verification are completed. Each store's `checkoutEnabled` flag defaults to false. The frontend never fabricates stock, prices, shipping promises or checkout success.

## Data and payment

The private `commerce` schema has been provisioned in the existing IZAKHONO WebStart Supabase project. All eight tables have RLS enabled; `anon` and `authenticated` have no table SELECT privileges; `service_role` has backend access.

The API source is in `supabase/functions/commerce-network-api/index.ts`. Deployment was blocked by the Supabase project's maximum Edge Function count. No existing production function was replaced or removed to make room. The function must be deployed after the project function capacity is increased or an existing unused function is safely retired.

Customer checkout is iKhokha-only through the existing IZAKHONO I-Pay integration. The frontend contains no provider secret and cannot mark a payment as successful. Checkout remains closed until a verified I-Pay merchant connection, active supplier catalogue and end-to-end test order are in place. Fulfilment must wait for I-Pay authoritative reconciliation.

## Deployment

Owned-first deployment target: IZAKHONO HOST / NODE01 logical runtime. The enrolled owner laptop was offline during this build session. External hosting remains reversible and is not treated as live by default. Do not call the site live until DNS, TLS, monitoring, backup/restore and real-device acceptance pass.

## Checks

Run `node tests/storefront.test.mjs` from this directory. The storefront data/logic checks were run locally during this build; the GitHub Actions workflow is included but has not yet executed on the draft PR.
