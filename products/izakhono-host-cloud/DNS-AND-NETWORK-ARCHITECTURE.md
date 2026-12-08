# IZAKHONO HOST CLOUD — DNS and Network Architecture

Status: architecture baseline; no DNS zones, nameservers, records, routes or firewall rules changed.

## DNS service layers

### Public authoritative DNS
Own the customer-facing DNS management product and zone lifecycle API. Authoritative hosting can initially use an approved upstream DNS provider behind a provider adapter. The customer API and zone inventory remain IZAKHONO-owned.

Capabilities:
- zone create/import/export and ownership verification;
- A, AAAA, CNAME, MX, TXT, SRV, CAA and supported HTTPS/SVCB records;
- DNSSEC signing/status and DS publication workflow;
- record validation, TTL policy, change history and rollback;
- zone transfer/import, audit and API tokens;
- health checks and multi-provider migration.

Never claim public authority for a private namespace. Never publish an A/AAAA record until the destination address is verified and the owner authorizes publication.

### Private recursive DNS
Use a redundant recursive resolver service (Unbound or equivalent) with DNSSEC validation, cache controls, query logging policy and restricted network access. Resolver endpoints are private to approved networks.

### Internal service discovery
Use CoreDNS or equivalent for private service names, cluster discovery and split-horizon records. Internal zones must not leak private hostnames, IPs or service metadata to public resolvers.

### Private IZAKHONO namespaces
Private namespaces such as .iz are private-network-only unless and until a valid public delegation path exists. Use TXT reservations for ownership/intent where appropriate; do not invent public A/AAAA records or claim global resolvability. VPN/overlay membership and resolver access are separate controls.

## DNS zone model

Each zone has:
- IZAKHONO zone ID and tenant/project ownership;
- canonical domain name and verified control evidence;
- provider adapter and private provider zone locator;
- authoritative nameserver set and DNSSEC state;
- record set with typed values, TTL and routing policy;
- change version, actor, approval, timestamp and rollback reference.

Mutations are idempotent, tenant-scoped and audited. High-impact changes (NS, DS, MX, apex, wildcard and service endpoint changes) require elevated confirmation and preflight validation.

## DNS API surface

- POST /v1/dns/zones — create/import a zone after ownership checks.
- GET /v1/dns/zones — list zones in the caller's tenant.
- GET /v1/dns/zones/{zoneId} — zone details and authoritative status.
- PATCH /v1/dns/zones/{zoneId} — update permitted zone settings.
- DELETE /v1/dns/zones/{zoneId} — staged deletion with explicit confirmation.
- GET /v1/dns/zones/{zoneId}/records — list records.
- POST /v1/dns/zones/{zoneId}/records — create validated record.
- PATCH /v1/dns/zones/{zoneId}/records/{recordId} — update record.
- DELETE /v1/dns/zones/{zoneId}/records/{recordId} — delete with audit.
- POST /v1/dns/zones/{zoneId}/verify — verify domain control.
- POST /v1/dns/zones/{zoneId}/dnssec/prepare — produce DS/DNSSEC readiness report.
- POST /v1/dns/zones/{zoneId}/rollback — restore a prior approved zone version.

## Network planes

1. Public edge: inbound HTTPS only by default; rate limiting and WAF integration.
2. Management: private access through approved VPN/zero-trust identity; no public SSH by default.
3. Control: API-to-worker and scheduler traffic; mutually authenticated service identity.
4. Data: database, cache, queue and object-storage traffic; private-only.
5. Tenant: isolated workload segments with explicit egress policy.
6. Backup: restricted transfer path to independent encrypted storage.

## Network products

- Private networks and subnets.
- Firewall policies and security groups.
- Static public IPs and IPv6 allocation.
- Private overlay/VPN peers.
- Load balancers and health checks.
- NAT/egress gateways with usage accounting.
- Network flow and abuse telemetry.

## Security defaults

- Deny inbound unless a named service requires it.
- Never expose PostgreSQL, Redis/Valkey, object-store admin, Docker API, internal DNS or metrics endpoints publicly.
- Rate-limit DNS and API endpoints; protect against amplification and abuse.
- Use TLS for public endpoints and mTLS/service identity for internal sensitive traffic.
- Keep customer zones separate from platform internal zones.
- Validate DNS changes against existing records and avoid deleting unrelated records.
- Preserve prior zone snapshots and provide rollback.

## Provider and ownership boundary

IZAKHONO owns DNS zone inventory, customer interface, API contract, policy, audit and billing. Upstream DNS provider IDs and credentials remain private adapter metadata. Registrar nameserver changes require domain-owner authorization and must never be inferred from a successful record write.
