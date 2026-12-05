# IZAKHONO CLOUD — Existing Platform Integration Map

## Decision: extend the existing IZAKHONO stack; do not rebuild duplicate products

Repository inspection confirms that IZAKHONO already has meaningful foundations that IZAKHONO CLOUD must orchestrate rather than replace:

- `products/izakhono-host/` — owned-first hosting control plane, customer/domain/site/job ledger, native site provisioning, DNS adapter boundary, Caddy/HTTPS admission and owned runtime compose baseline.
- `infra/contabo/` — replaceable execution-host provisioning and read-only inventory scripts, target profiles, host bootstrap and runtime release flow.
- `infra/authoritative-dns/` — authoritative DNS primary/secondary deployment foundations, zone provisioning and cutover verification.
- `products/izakhono-mail/` — Stalwart-based mail product and runtime foundations.
- `products/izakhono-host/` — HOST control API and deployment/runtime integration.
- Existing repository root — Cloudflare Worker/Wrangler application and D1 patterns, plus existing CI and validation conventions.
- NODE01–NODE04 — IZAKHONO logical software/runtime identities, never physical servers or provider instances.

## Cloud-provider equivalence

Hetzner Cloud exposes compute, network, storage, images, firewalls, projects and an API. IZAKHONO CLOUD must provide these product capabilities through its own API and console. The provider adapter is deliberately below the product API.

## First adapters

1. `mock` — deterministic, local-only adapter for contract and policy tests; must never call a paid service.
2. `contabo` — reuse the existing `infra/contabo/` integration as a replaceable capacity adapter. Existing account credentials are not assumed to be present or connected.
3. `owned-runtime` — bind logical node roles to separately verified IZAKHONO-operated execution hosts. NODE01 is not itself a physical host.
4. `other-provider` — future adapters implement the same capability contract; no provider is required by the control plane.

## Integration requirements

- Preserve existing HOST customer, domain, site, job and audit data. Do not fork a second hosting ledger.
- Route DNS operations through the existing IZAKHONO DNS product and require verification evidence before delegation/cutover.
- Route site deployments through existing IZAKHONO HOST and DEPLOY capabilities.
- Keep mail provisioning behind the existing IZAKHONO MAIL service boundary.
- Reuse existing FORTRESS policy/evidence controls where available.
- Provider API credentials must be injected from a secret store at runtime; never committed, echoed, or returned.
- Existing Contabo scripts may provision paid capacity. They must remain gated by explicit account, SKU, cost and purchase approval.
- Do not bind a logical node identity to an unverified laptop or assume the user's desktop is a production host.

## Build order

1. Implement the IZAKHONO CLOUD capability interfaces and mock adapter.
2. Add an adapter over existing HOST/Contabo capabilities without changing their public behaviour.
3. Add a unified resource inventory and operation/audit model.
4. Add the IZAKHONO CLOUD owner console and scoped API credentials.
5. Test full lifecycle against mock; test provider adapters in non-production only when a verified account and explicit approval exist.
6. Activate owned capacity only after host ownership, hardware suitability, network reachability, backup, monitoring and security controls are verified.

## Hard boundary

IZAKHONO can own the software, control plane, APIs, product, orchestration, DNS authority and customer relationship. A Hetzner-like service also needs real compute hardware, storage, routable network capacity, facilities/power or contracted colocation, and 24/7 operational coverage. This integration map does not claim those physical assets are already owned or operational.