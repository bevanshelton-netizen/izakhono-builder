# IZAKHONO EDGE — Network and Security Boundaries

## Trust zones

1. Public edge: accepts untrusted Internet traffic; contains only hardened ingress services.
2. Gateway service zone: reverse proxy, TLS and WAF; no direct access to management interfaces.
3. Tenant origin zone: application origins reachable only through approved routes and authenticated origin policy.
4. Control zone: private management API, deployment agents and signed configuration distribution.
5. Data zone: DNS state, object storage, metrics and audit data with least-privilege service identities.
6. Worker sandbox zone: ephemeral isolated workloads with strict CPU, memory, duration and egress limits.
7. Backup/recovery zone: independent credentials and failure domain; no default production ingress.

## Network invariants

- Management endpoints are not exposed on public ingress.
- DNS authoritative service is isolated from recursive resolver service.
- Recursive DNS is never an open resolver.
- Zone transfers are authenticated and source-restricted.
- Origin services do not bypass the public edge unless an explicit, tested exception exists.
- Internal service-to-service access uses authenticated identities and explicit policy.
- Public health endpoints disclose no secrets, tenant data or infrastructure inventory.
- Worker egress is denied by default and allowlisted by policy.
- Cache storage is tenant-separated; private response caching is disabled by default.
- Administrative actions are authenticated, authorized, rate-limited and audited.
- Control-plane outage must not cause unreviewed configuration rollout or cross-tenant fallback.

## DDoS and global network reality

Application-layer WAF and rate limiting can be implemented in IZAKHONO software. They do not, by themselves, provide volumetric DDoS absorption.

Volumetric protection depends on upstream network capacity and controls: transit providers, peering, route engineering, scrubbing capacity, filtering, and operational response. Anycast requires routable IP resources, an ASN, BGP capability, multiple independent sites and tested routing policy. These are separate prerequisites from the software control plane.

Until those dependencies are verified, describe the service accurately as an owned edge gateway with application security—not a global DDoS network.

## Data minimization

Store only what is needed for delivery, billing, security and service operations. Avoid persistent per-visitor identity. Security logs should use bounded retention, access control and purpose limitation. Do not add advertising identifiers, cross-site trackers, fingerprinting or behavioural profiles.

## Failure behaviour

- Missing or invalid tenant route: reject request; never route to another tenant.
- Missing certificate: serve controlled failure; never downgrade silently.
- Missing WAF policy: apply safe baseline or block promotion.
- Origin unavailable: bounded retry, clear 5xx/maintenance response; no cross-tenant fallback.
- Cache key uncertainty: bypass cache.
- Worker quota exceeded: terminate worker and record a bounded security event.
- Control plane unavailable: continue only with last-known signed configuration within its approved validity window; otherwise fail closed.
- DNS secondary out of sync: alert and block zone promotion.
