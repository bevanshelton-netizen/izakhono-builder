# IZAKHONO Commerce Network

A shared, independent storefront application for five separately branded shops. Each brand is routed by its own hostname or explicit store path; product catalogues, policies and checkout readiness remain store-scoped.

## Storefronts

- IZAKHONO STYLE — fashion and accessories
- IZAKHONO HOME — home and living
- IZAKHONO BEAUTY — beauty and personal-care accessories
- IZAKHONO TECH — electronics and gadgets
- IZAKHONO LIFESTYLE — gifts, travel and everyday products

## Local preview

Serve this directory with any static HTTP server and open:
- `/style/`
- `/home/`
- `/beauty/`
- `/tech/`
- `/lifestyle/`

The app is dependency-free and can be packaged into the IZAKHONO-owned runtime.

## Readiness behavior

The initial catalogues intentionally contain no sellable SKUs. A product becomes visible and purchasable only after supplier identity, product provenance, stock, landed cost, shipping, returns and sample-order verification are completed. Each store's `checkoutEnabled` flag defaults to false. The frontend never fabricates stock, prices, shipping promises or checkout success.

## Payment

Customer checkout is iKhokha-only through the existing IZAKHONO I-Pay integration. The frontend contains no provider secret and cannot mark a payment as successful. The production API must create an I-Pay transaction and obtain a payment link from the guarded iKhokha adapter. Fulfilment must wait for the I-Pay authoritative reconciliation event.

## Deployment

Owned-first deployment target: IZAKHONO HOST / NODE01 logical runtime. External hosting is a reversible fallback only after owner infrastructure preflight and owner-approved cutover. Do not call the site live until DNS, TLS, monitoring, backup/restore and real-device acceptance pass.

## Checks

Run `node tests/storefront.test.mjs` from this directory.
