# IZAKHONO EDGE — Native Edge, DNS & Security Platform

IZAKHONO EDGE is the owned-first alternative to a managed edge platform. It unifies existing IZAKHONO HOST, authoritative DNS, Caddy/TLS and FORTRESS capabilities under one control plane. It does not require Cloudflare or another hosted edge control plane.

## Ownership model

- **Control plane:** domain inventory, origin routes, security policies, health checks and append-only audit.
- **Authoritative DNS:** existing IZAKHONO PowerDNS/Knot/BIND services; primary and secondary must occupy separate failure domains.
- **Edge gateway:** IZAKHONO HOST Caddy with this native policy service in front of tenant origins.
- **TLS:** Caddy ACME automation; on-demand issuance only for provisioned domains.
- **Security:** request validation, rate limits, IP/method/path rules, origin restrictions and FORTRESS audit integration.
- **Distribution:** regional edge nodes and cache tiers added as owned capacity becomes available.

## Implemented in this release

- Native Node.js 22 service; no Cloudflare Workers, D1 or proprietary edge runtime dependency.
- Isolated PostgreSQL database and schema for domain, route, policy, health, incident, rate-counter and append-only audit data.
- Authenticated control API and operator dashboard.
- Caddy `forward_auth` integration for request policy enforcement.
- Atomic PostgreSQL rate-limit counters, hostname/origin validation, method allow-lists, IP rules, path rules and common exploit-pattern checks.
- Capability endpoint clearly separates implemented software from unprovisioned global anycast, CDN, volumetric DDoS scrubbing and public protection.
- Node 22 CI tests and optional Docker Compose overlay for the existing IZAKHONO HOST runtime.

## Existing IZAKHONO components reused

- `products/izakhono-host/edge/Caddyfile` — public HTTPS reverse proxy and TLS admission.
- `infra/authoritative-dns` and `products/izakhono-dns` — owned authoritative DNS and bootstrap.
- `infra/owned-runtime` — Caddy/Knot owned runtime baseline.
- `products/izakhono-fortress` and `products/fortress-security` — security policy and audit capabilities.

No existing customer DNS zone, mail record, HOST database or another venture's infrastructure is overwritten.

## API

Control-plane routes require `Authorization: Bearer <EDGE_ADMIN_TOKEN>`:

- `GET /health`
- `GET /api/capabilities`
- `GET|POST /api/domains`
- `GET|POST /api/routes`
- `GET|POST /api/policies`
- `POST /api/evaluate`
- `GET /api/audit`

The internal Caddy endpoint `GET /internal/authorize` requires a separate `EDGE_GATEWAY_TOKEN`. Caddy supplies the forwarded host, URI, method and client IP; direct public access to this endpoint must be blocked by network policy.

## Run locally

Requires Node.js 22+ and an IZAKHONO-controlled PostgreSQL database.

```bash
cd products/izakhono-edge
npm install
export DATABASE_URL='postgresql://edge_user:...@127.0.0.1:5432/izakhono_edge'
export EDGE_ADMIN_TOKEN='use-a-long-random-secret'
export EDGE_GATEWAY_TOKEN='use-a-different-long-random-secret'
npm run migrate
npm test
npm start
```

Never commit production secrets. Use the owner-controlled secret manager.

## Attach to the existing HOST runtime

The optional overlay `docker-compose.edge.yml` creates a **separate PostgreSQL database and volume**. It does not reuse the HOST database or another product's database. From the repository root, after generating three separate secrets and placing them in the protected runtime environment:

```bash
docker compose -f products/izakhono-host/docker-compose.owned.yml -f products/izakhono-edge/docker-compose.edge.yml --profile edge up -d edge-control-plane
```

The service is private on the existing `izakhono` Docker network; it does not publish port 8787 to the Internet. This is an optional activation command, not proof that it has been run. Add `edge/Caddy-forward-auth.snippet` only to an explicitly selected, tested site block after domain and origin verification. Existing HOST public routes are not automatically put behind the new policy engine.

## Caddy integration

The reviewed snippet is `edge/Caddy-forward-auth.snippet`. It must be added to the correct provisioned site block and tested in staging before activation. The edge-policy service must be reachable only on the private service network; never publish port 8787 directly to the Internet. Set a distinct gateway token in Caddy and the service.

## Production boundaries

A control plane cannot itself absorb a volumetric DDoS attack when an upstream link is saturated. Global-scale mitigation requires multiple independent POPs, sufficient upstream transit/peering, scrubbing capacity and operational agreements. IZAKHONO EDGE builds regional capacity progressively and may use temporary upstream transit/scrubbing adapters without making a third-party control plane mandatory.

This release does **not** claim global anycast, global CDN coverage, volumetric DDoS scrubbing, deployed DNS authority, live customer TLS, or production traffic protection. Those capabilities require independently verified infrastructure and external probes.

## Activation gates

1. Identify and approve each actual execution host and network location. NODE01 remains a logical software identity, not a physical machine.
2. Deploy primary and secondary authoritative DNS in independent failure domains.
3. Verify UDP/TCP 53 externally, SOA/NS consistency, parent delegation and glue.
4. Deploy the edge gateway and policy service; test origin isolation and fail-closed behaviour.
5. Configure TLS email and verify certificate issuance/renewal from the public Internet.
6. Load-test rate limiting and request inspection; test backup/restore and failover.
7. Verify external HTTPS, DNS and origin reachability before marking any domain protected/live.

External DNS/CDN/WAF services are optional adapters or temporary resilience providers. They are not the system of record.
