# IZAKHONO EDGE

IZAKHONO-owned edge, DNS, application delivery and security platform.

IZAKHONO EDGE is the provider-neutral platform layer that gives IZAKHONO and its customers first-party control over public DNS, TLS, routing, caching, application security, edge execution and media delivery.

It is designed to become the IZAKHONO-owned alternative to a Cloudflare-style edge service. Cloudflare may be used as an optional upstream adapter during migration or for specific external reachability needs, but it is not a required control plane, runtime dependency, source of truth or permanent traffic path.

## Product boundary

IZAKHONO EDGE is a separately deployable product. It may reuse shared IZAKHONO identity, FORTRESS policy, HOST provisioning and resilience contracts, but it must not depend on another product's private runtime or tenant database.

## Service families

| Service | Responsibility | Initial implementation direction |
| --- | --- | --- |
| EDGE CONTROL | Zones, routes, policies, certificates, cache rules, deployments and audit | Native control-plane API and console |
| EDGE DNS | Authoritative DNS zones, records, DNSSEC and secondary replication | Knot DNS / PowerDNS adapters |
| EDGE GATEWAY | Public ingress, reverse proxy, TLS and origin routing | Caddy baseline with provider-neutral gateway contract |
| EDGE CACHE | Static and cacheable content delivery | NGINX/Varnish-compatible cache adapter and object-store origin |
| EDGE SHIELD | WAF, bot/rate controls, abuse controls and security events | Coraza + OWASP CRS, FORTRESS policy integration |
| EDGE WORKERS | Isolated request-time code and scheduled jobs | WASM/container runtime adapter with strict resource limits |
| EDGE STORAGE | S3-compatible object and media delivery | MinIO-compatible owned storage adapter |
| EDGE CERTS | ACME issuance, renewal and certificate inventory | ACME-compatible certificate manager |
| EDGE OBSERVE | Service health, aggregate traffic and security evidence | Privacy-preserving operational metrics; no ad IDs or profiling |

## Architecture principles

1. Owned first: IZAKHONO owns source, control-plane state, policies, tenant data and deployment manifests.
2. Provider neutral: DNS, compute, storage, certificates, cache and upstream connectivity are replaceable adapters.
3. No mandatory Cloudflare or Vercel: neither service is a runtime prerequisite.
4. NODE01 is software: logical software identities never represent physical servers, VMs or network appliances.
5. Tenant isolation: zones, origins, certificates, cache namespaces, worker identities, storage and audit records are tenant-scoped.
6. Fail closed: missing ownership proof, policy, origin validation, certificate state or security evidence blocks promotion.
7. No false global-network claims: a global anycast CDN requires independently verified POPs, IP space, ASN, BGP transit/peering and capacity. A single owned edge location is not a global CDN.
8. Privacy first: no cross-site tracking, behavioural profiling, ad identifiers or sale of traffic data. Operational security logs are purpose-limited, access-controlled and retained under explicit policy.
9. Reversible: every public traffic cutover has a tested rollback path and DNS TTL plan.
10. Evidence over status labels: code and CI are not proof of public DNS, TLS, routing, mitigation or performance.

## Network tiers

- Tier 0 — Control plane: authenticated API, tenant and policy state, audit ledger, release manifests.
- Tier 1 — Owned single-region edge: authoritative DNS, TLS gateway, WAF, cache and origin routing on verified IZAKHONO execution capacity.
- Tier 2 — Multi-site edge: independently operated edge locations with health-based routing and replicated policy/configuration.
- Tier 3 — Anycast/global delivery: only after ASN/IP allocation, BGP operations, transit/peering, DDoS upstream arrangements, multi-region capacity and external route validation are proven.

Tier 1 can provide real owned edge services. It must not be marketed as a global anycast CDN.

## Security model

- Tenant and operator authentication through IZAKHONO identity.
- FORTRESS authorization for privileged operations and policy changes.
- Signed, versioned zone and gateway configuration.
- Origin allowlists and authenticated origin connections where supported.
- WAF rules managed as reviewed, versioned policy bundles.
- Per-tenant quotas and bounded worker CPU, memory, execution time and egress.
- No customer-supplied arbitrary host shell commands.
- Secret references only; never persist raw credentials in source or public manifests.
- Audit before activation; security policy failures block release.
- Cache keys must include tenant and host context; authenticated/private responses are never shared by default.
- Emergency deny/disable controls remain available independently of normal request handling.

## Delivery roadmap

### Phase A — contracts and inventory
Define API/data contracts, zone lifecycle, routing, certificate, cache, WAF, worker and tenant models. Inventory the current HOST, DNS, FORTRESS and resilience components and reuse them through stable interfaces.

### Phase B — single-site owned edge
Implement control-plane API, signed config rendering, DNS adapter, Caddy gateway, ACME, Coraza WAF, cache adapter, health probes and safe rollback. Run in a non-production staging namespace first.

### Phase C — tenant console and provisioning
Integrate typed HOST provisioning jobs. Add zone/site onboarding, validation, TLS status, cache controls, WAF policy management and audit history.

### Phase D — worker and object delivery
Add isolated WASM/container workers, scheduled jobs, object storage, signed uploads, cache purge and media delivery.

### Phase E — multi-site resilience
Add a second independent owned edge site, configuration replication, health-aware routing, DNS secondary service, backup/restore and regional failover exercises.

### Phase F — network expansion
Assess public IP resources, ASN, BGP, upstream transit/peering, DDoS service and POP economics. Do not enable anycast until the network prerequisites are contracted and independently verified.

## Production acceptance gates

A service is live only when its own acceptance evidence passes:

- domain ownership and zone authority verified;
- authoritative DNS answers validated from independent external resolvers;
- DNSSEC chain validated where enabled;
- public IPv4 and IPv6 routes verified where claimed;
- TLS issuance, chain, renewal and hostname checks pass;
- gateway routes to the correct tenant origin;
- WAF positive and negative test corpus passes;
- cache isolation and authenticated-response bypass tests pass;
- origin outage, edge restart and rollback tests pass;
- rate-limit and abuse-control tests pass;
- security logs and audit evidence are available without profiling;
- backups and isolated restore have passed;
- capacity, latency and error budgets are measured at the actual deployed site;
- public cutover has an owner-approved rollback plan.

## Explicit non-claims

Until independently tested, IZAKHONO EDGE does not claim global anycast, global DDoS absorption, worldwide POP coverage, automatic bot detection, zero downtime, unlimited bandwidth or production readiness. A successful build, passing CI, configured DNS zone or running local container is not a public service launch.

## Relationship to existing IZAKHONO products

- IZAKHONO HOST owns customer site provisioning and native runtime lifecycle.
- IZAKHONO EDGE owns ingress, DNS, TLS, routing, caching, WAF, workers and edge delivery.
- FORTRESS owns shared security policy, identity assurance, privileged-action controls and incident evidence.
- IZAKHONO Resilience Operations owns backup manifests, verification and recovery orchestration.
- IZAKHONO ONE provides portfolio-level visibility and authorized control, not a shared product runtime.

Each remains independently deployable with tenant-scoped data and explicit API contracts.


## Native EDGE gateway implementation

The first executable gateway is in `gateway/` and is built into the owned HOST ingress. It provides explicit host and path routing, fixed-origin reverse proxying, unknown-host denial, request method/path/body limits, rate limiting, upstream timeouts, browser security headers, bounded public-static caching and authenticated cache purge. The gateway has its own Node 22 test suite and container image.

This gateway is a single-site Layer-7 delivery component. It is not a global CDN, anycast network or volumetric DDoS scrubbing service. DNS authority, TLS termination, WAF/OWASP CRS, distributed cache, workers and multi-site network capabilities remain separately gated by the acceptance plan above.
