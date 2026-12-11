# IZAKHONO EDGE — Native Edge, DNS & Security Platform

IZAKHONO EDGE is the owned-first alternative to a managed edge platform. It unifies existing IZAKHONO HOST, authoritative DNS, Caddy/TLS and FORTRESS capabilities under one control plane. It does not require Cloudflare or another hosted edge control plane.

## Ownership model

- **Control plane:** domain inventory, origin routes, security policies, health checks and append-only audit.
- **Authoritative DNS:** existing IZAKHONO BIND controller and primary/secondary service; secondaries must occupy separate failure domains.
- **Edge gateway:** IZAKHONO HOST Caddy with this native policy service in front of tenant origins.
- **TLS:** Caddy ACME automation; on-demand issuance only for provisioned domains.
- **Security:** request validation, rate limits, IP/method/path rules, origin restrictions and FORTRESS audit capabilities.
- **Distribution:** regional edge nodes and cache tiers added as owned capacity becomes available.

## Implemented in this release

- Native Node.js 22 service; no Cloudflare Workers, D1 or proprietary edge runtime dependency.
- Isolated PostgreSQL database for domain, route, policy, health, incident, rate-counter and append-only audit data.
- Authenticated control API and operator dashboard.
- Caddy forward-auth integration for request policy enforcement.
- Atomic PostgreSQL rate-limit counters, hostname/origin validation, method allow-lists, IP rules, path rules and common exploit-pattern checks.
- Origin staging resolves hostnames and rejects any non-public A/AAAA result; unresolved names fail closed. This is only a registration-time check.
- New DNS-pinned origin connector helper resolves all A/AAAA answers, rejects mixed or non-public answers, selects a validated address and pins the socket lookup to that address. HTTPS keeps the original hostname for TLS SNI and certificate verification. Redirects are not followed automatically.
- New reverse-proxy handler streams requests and responses through the pinned connector, strips hop-by-hop and client-supplied internal forwarding headers, applies an upstream timeout, and relays redirects without following them. Header-isolation regression tests are included.
- Regression tests cover private IPv4/IPv6 answers, empty DNS answers, credential-bearing URLs and the pinned socket lookup.
- Optional private Varnish edge-cache tier with authenticated/dynamic request bypass and short HTML/static asset TTLs.
- Adapter to the existing IZAKHONO DNS controller for A, AAAA, CNAME and TXT changes and authoritative resolution, scoped to one configured zone.
- Capability endpoint separates configured adapters from verified global anycast, CDN, volumetric DDoS scrubbing and public protection.
- Optional Docker Compose overlay for the existing IZAKHONO HOST runtime and Node 22 CI tests.

## Existing IZAKHONO components reused

- products/izakhono-host/edge/Caddyfile — public HTTPS reverse proxy and TLS admission.
- infra/izakhono-dns — owned BIND primary/secondary and DNS controller.
- infra/owned-runtime — Caddy/Knot owned runtime baseline.
- products/izakhono-fortress and products/fortress-security — security policy and audit capabilities.

No existing customer DNS zone, mail record, HOST database or another venture's infrastructure is overwritten.

## API

Control-plane routes require Authorization: Bearer EDGE_ADMIN_TOKEN:

- GET /health
- GET /api/capabilities
- GET|POST /api/domains
- GET|POST /api/routes
- GET|POST /api/policies
- POST /api/evaluate
- GET /api/audit
- GET /api/dns/status
- POST|DELETE /api/dns/records
- GET /api/dns/resolve?name=www

The DNS API adapter requires IZAKHONO_DNS_API_URL, IZAKHONO_DNS_API_KEY and EDGE_DNS_ZONE. Record names are relative to that exact zone. Only A, AAAA, CNAME and TXT are accepted. TXT values are quoted as a single string and control characters, quotes and backslashes are rejected to prevent command injection into the DNS update client.

The internal Caddy endpoint GET /internal/authorize requires a separate EDGE_GATEWAY_TOKEN. Caddy supplies forwarded host, URI, method and client IP; direct public access to this endpoint must be blocked by network policy.

## Run locally

Requires Node.js 22+ and an IZAKHONO-controlled PostgreSQL database.

    cd products/izakhono-edge
    npm install
    export DATABASE_URL='postgresql://edge_user:...@127.0.0.1:5432/izakhono_edge'
    export EDGE_ADMIN_TOKEN='use-a-long-random-secret'
    export EDGE_GATEWAY_TOKEN='use-a-different-long-random-secret'
    npm run migrate
    npm test
    npm start

Never commit production secrets. Use the owner-controlled secret manager.

## Attach to the existing HOST runtime

The optional overlay docker-compose.edge.yml creates a separate PostgreSQL database and volume. It does not reuse the HOST database or another product's database. From the repository root, after generating strong separate secrets and placing them in the protected runtime environment:

    docker compose -f products/izakhono-host/docker-compose.owned.yml -f products/izakhono-edge/docker-compose.edge.yml --profile edge up -d edge-control-plane

The service is private on the existing izakhono Docker network; it does not publish port 8787 to the Internet. The existing DNS API must also be attached to that network using infra/izakhono-dns/docker-compose.edge-network.yml, and its API key must be provided to EDGE through the secret manager. This does not publish the DNS API publicly. These are activation instructions, not proof that the services have been started.

The optional Varnish service is a local cache tier, not a multi-region CDN. It bypasses authenticated, cookie-bearing and dynamic API requests. The Caddy forward-auth snippet sends approved traffic through this cache. Cache invalidation and content-purge controls are not yet exposed in the admin API.

The DNS-pinned connector and reverse-proxy handler are implemented as separate modules, but the handler is not yet wired to the public HOST request path. No origin route may be enabled until route lookup and gateway authorization are integrated, the handler is exercised end-to-end against controlled origins, TLS hostname verification and Host/SNI behavior are verified, redirect handling is confirmed, and fail-closed tests pass. The handler relays redirects without following them. The gateway must remain fail-closed if EDGE or its database is unavailable. Existing HOST public routes are not automatically put behind the new policy engine.

## Production boundaries

A control plane cannot itself absorb a volumetric DDoS attack when an upstream link is saturated. Global-scale mitigation requires multiple independent POPs, sufficient upstream transit/peering, scrubbing capacity and operational agreements. IZAKHONO EDGE builds regional capacity progressively and may use temporary upstream transit/scrubbing adapters without making a third-party control plane mandatory.

This release does not claim global anycast, global CDN coverage, volumetric DDoS scrubbing, deployed DNS authority, live customer TLS, or production traffic protection. Those capabilities require independently verified infrastructure and external probes.

## Activation gates

1. Identify and approve each actual execution host and network location. NODE01 remains a logical software identity, not a physical machine.
2. Deploy primary and secondary authoritative DNS in independent failure domains.
3. Verify UDP/TCP 53 externally, SOA/NS consistency, parent delegation and glue.
4. Integrate the pinned connector into the proxy path and test gateway-to-origin behavior, redirects, Host/SNI, and fail-closed operation.
5. Deploy the edge gateway and policy service; test origin isolation and fail-closed behaviour.
6. Configure TLS email and verify certificate issuance/renewal from the public Internet.
7. Load-test rate limiting and request inspection; test backup/restore and failover.
8. Verify external HTTPS, DNS and origin reachability before marking any domain protected/live.

External DNS/CDN/WAF services are optional adapters or temporary resilience providers. They are not the system of record.
