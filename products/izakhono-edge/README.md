# IZAKHONO EDGE — Native Edge, DNS & Security Platform

IZAKHONO EDGE is the owned-first alternative to a managed edge platform. It unifies the existing IZAKHONO HOST, authoritative DNS, Caddy/TLS and FORTRESS capabilities under one control plane. It is not a wrapper that requires Cloudflare.

## Ownership model

- **Control plane:** domain inventory, origin routes, security policies, cache rules, health checks, audit events and deployment evidence.
- **Authoritative DNS:** existing IZAKHONO authoritative DNS service (PowerDNS/Knot/BIND adapters); primary and secondary must be in separate failure domains.
- **Edge gateway:** existing IZAKHONO HOST Caddy edge with an authorization/policy service in front of tenant origins.
- **TLS:** Caddy ACME automation, on-demand issuance only for provisioned domains, certificate renewal/expiry evidence.
- **Security:** FORTRESS policy engine, request validation, rate limits, origin restrictions, audit trail and incident controls.
- **Distribution:** regional edge nodes and cache tiers are added as IZAKHONO-owned capacity becomes available.

## What this release implements

- Strict validation for hostnames, origins, route targets and security policy objects.
- Explainable request policy evaluation: host allow-list, HTTP method, path traversal, common exploit patterns, IP allow/deny and rate limits.
- Durable D1-compatible schema for domains, routes, policies, health checks, incidents and append-only audit events.
- Authenticated control API for domain/route/policy registration and policy evaluation.
- Readiness and capability endpoints that report configured versus verified capabilities.
- Operator dashboard for inventory, routes, policy status and audit events.
- CI tests for validation and policy decisions.

## Existing IZAKHONO components reused

- `products/izakhono-host/edge/Caddyfile` — public HTTPS reverse proxy and TLS admission.
- `infra/authoritative-dns` and `products/izakhono-dns` — owned authoritative DNS implementations and bootstrap.
- `infra/owned-runtime` — Caddy/Knot owned runtime baseline.
- `products/izakhono-fortress` and `products/fortress-security` — security policy and audit capabilities.

No existing customer DNS zone, mail record, HOST database or other venture's infrastructure is overwritten by this product.

## API

All control-plane routes require `Authorization: Bearer <EDGE_ADMIN_TOKEN>`:

- `GET /health` — process health.
- `GET /api/capabilities` — configured and verified capability status.
- `GET /api/domains` — registered domains.
- `POST /api/domains` — register a domain (does not change registrar delegation).
- `GET /api/routes` — origin routes.
- `POST /api/routes` — register an origin route.
- `GET /api/policies` — security policies.
- `POST /api/policies` — register a policy.
- `POST /api/evaluate` — evaluate a request against active policy.
- `GET /api/audit` — recent audit events.

## Local tests

```bash
node --test products/izakhono-edge/src/*.test.mjs
```

## Production boundaries — important

This repository contains software and configuration, not proof of public network capacity. A control plane cannot itself absorb a volumetric DDoS attack when the upstream link is saturated. Global-scale mitigation requires multiple independent POPs, sufficient upstream transit/peering, scrubbing capacity and operational agreements. IZAKHONO EDGE will build regional capacity progressively and may use temporary upstream transit/scrubbing adapters without making a third-party control plane mandatory.

The current implementation does **not** claim global anycast, global CDN coverage, volumetric DDoS scrubbing, deployed DNS authority, live customer TLS, or production traffic protection. Those capabilities require independently verified infrastructure and external probes.

## Activation gates

1. Identify and approve each actual execution host and network location. NODE01 remains a logical software identity, not a physical machine.
2. Deploy primary and secondary authoritative DNS to independent failure domains.
3. Verify UDP/TCP 53 externally, SOA/NS consistency, parent delegation and glue.
4. Deploy the edge gateway and policy service; test origin isolation and fail-closed behaviour.
5. Configure TLS email and verify certificate issuance/renewal from the public Internet.
6. Load-test rate limiting and request inspection; test backup/restore and failover.
7. Verify external HTTPS, DNS and origin reachability before marking any domain protected/live.

External DNS/CDN/WAF services are optional adapters or temporary resilience providers. They are not the system of record.
