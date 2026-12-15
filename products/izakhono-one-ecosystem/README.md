# IZAKHONO ONE Ecosystem

IZAKHONO ONE is the unified customer-facing business ecosystem connecting the Super Account proposition, Growth Exchange, Business AI, Merchant workflows, Global trade pathways and FORTRESS protection.

## Live public surface

The IZAKHONO ONE HUB Edge Function was extended in-place to version 25. This was an additive update to an existing function because the Supabase project had reached its function-count limit; no paid plan upgrade or duplicate function was created.

- Public ecosystem page: `/functions/v1/izakhono-one-hub?route=ecosystem`
- Direct workspace: `/functions/v1/izakhono-one`
- Gateway workspace route: `?app=one`
- Gateway overview route: `?app=one-overview`
- Gateway professional partner route: `?app=one-partners`
- Professional partner network: `/functions/v1/izakhono-partners`
- Founding 1,000 interest registration: `/functions/v1/izakhono-one-interest`
- Health: `/functions/v1/izakhono-one-hub?route=health`
- Portfolio manifest: `/functions/v1/izakhono-one-hub?route=manifest`
- Market position: `/functions/v1/izakhono-one-hub/api/market-position`
- Module lookup: `/functions/v1/izakhono-one-hub/api/resolve/{slug}`

## Product boundaries

- **SUPER ACCOUNT:** business-facing financial workspace. Deposit-taking, custody, regulated payments, credit and insurance remain with authorised providers unless IZAKHONO secures the required permissions.
- **GROWTH EXCHANGE:** curated discovery and opportunity network. Counterparties, listings and opportunities must be verified before being represented as approved.
- **BUSINESS AI:** planning and workflow intelligence; capabilities are enabled only when their model and workflow runtimes are verified.
- **FORTRESS:** shared protection layer and independent institutional product. It provides risk signals and protective controls; it does not hold funds, make unreviewable accusations or automatically confiscate legitimate customer funds.
- **MERCHANT:** customer, sales, order and collection workflows connected to authorised payment providers.
- **GLOBAL:** partner-led market entry and trade discovery, subject to local legal and operational readiness.

## Architecture

- One customer experience and identity foundation.
- Independently deployable engines; no product engine depends on another product engine.
- Shared IZAKHONO CORE, ONE service registry, event/audit fabric and FORTRESS integration contracts.
- Owned-first infrastructure; external providers are replaceable adapters.
- NODE01 is a logical software/runtime identity, never a physical machine.
- No behavioural profiling, advertising IDs or cross-site tracking.

## Commercial positioning

Primary launch audience: South African SMEs, independent professionals, merchants, suppliers and growth-stage businesses.

Institutional audience: authorised banks and fintechs, payment providers, insurers, corporates and enterprise procurement teams.

Commercial model: flat-rate platform access, with no proprietary AI-credit wallet. Third-party provider charges may apply.

## Release truth

The public portfolio surface is deployed. This does **not** mean the complete platform is production-ready. NODE01 currently reports a control-plane heartbeat, but its workload worker is not attached. Production acceptance still requires end-to-end tests, security review, backup/restore evidence, operational monitoring and customer acceptance.


## Current readiness notes

- Public HTTP smoke tests passed for the health endpoint, ecosystem HTML, direct workspace gateway route, overview gateway route, professional partner gateway route, and interest-service input validation.
- The ONE ecosystem service remains staged with health marked unknown until module-level acceptance is complete.
- FORTRESS activation for IZAKHONO AFRICA (PTY) LTD is not production-ready: KYB remains pending and its API key is not yet provisioned. Payment rails and ledger readiness are recorded, but this does not constitute permission to process live funds.
- NODE01's managed database control-plane heartbeat is healthy. Its separate execution worker is not attached; no laptop dependency is intended.
- Full production acceptance still requires the owned workload worker, module-specific security and end-to-end tests, backup/restore evidence and operational approval.
