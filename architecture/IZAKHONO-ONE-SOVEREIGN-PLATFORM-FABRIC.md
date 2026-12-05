# IZAKHONO ONE — Sovereign Platform Fabric

**Status: architecture and existing software foundations identified; production activation not yet evidenced.**

## Executive decision

IZAKHONO ONE is the owner-controlled platform fabric for IZAKHONO. It must provide first-party equivalents to the essential capabilities currently obtained from Supabase, Cloudflare, Vercel, GitHub Actions and related SaaS providers.

NODE01 remains the existing IZAKHONO software platform and logical software identity. It is not a physical computer or hosting server. Runtime workers and execution substrates are separately provisioned, replaceable resources.

**Ownership invariant:** IZAKHONO controls canonical source, tenant data, identity policy, encryption keys, build definitions, artifact provenance, deployment intent, DNS zone state, audit history, backups and recovery. External vendors are adapters or temporary fallback capacity only.

## Capability replacement map

| External product | IZAKHONO-native service | Existing code foundation | Completion evidence |
|---|---|---|---|
| Supabase | **IZAKHONO DATA** | HOST runtime, PostgreSQL/MinIO/Valkey compose baseline, ONE database adapters and tests | Tenant-isolated PostgreSQL, migrations, PITR/backup restore, object storage, auth, realtime, RLS, service APIs and tested SDK |
| Cloudflare DNS | **IZAKHONO DNS** | `infra/authoritative-dns`, CoreDNS domain runtime, PowerDNS zone-store design | Two independently routed authoritative servers, UDP/TCP 53, API, DNSSEC, AXFR/IXFR, public delegation and external resolver tests |
| Cloudflare Edge/CDN | **IZAKHONO EDGE** | HOST Caddy edge and ingress baseline, DNS/route adapters | TLS automation, reverse proxy, cache, origin shielding, WAF/rate limits, health steering, observability and regional PoPs |
| Cloudflare security | **FORTRESS EDGE** | FORTRESS identity/security and HOST firewall/security policies | DDoS partner/transport strategy, WAF rules, bot controls, abuse response, incident runbooks and independently tested controls |
| Vercel | **IZAKHONO DEPLOY + HOST** | Builder, provisioner, HOST runtime, Super Cloud and portable Docker workloads | Reproducible build, OCI artifact registry, previews, immutable releases, zero-downtime rollout, health gates, rollback and public HTTPS |
| Vercel Functions | **IZAKHONO FUNCTIONS** | HOST runtime and job/worker foundations | Isolated request functions, background jobs, queues, quotas, timeouts, logs and autoscaling |
| GitHub Actions | **IZAKHONO CI** | `infra/izakhono-ci`, Builder validation and release workflows | Owned runners, source checkout, test/build pipeline, signed attestations, artifact promotion and webhook/API integration |
| GitHub repositories | **IZAKHONO CODE** | Internal repository service and content-hashed source snapshots | Private Git-compatible source, immutable refs, access control, mirroring/import/export and verified recovery |
| Vercel Blob / S3 | **IZAKHONO OBJECT** | MinIO baseline | S3-compatible tenant buckets, lifecycle/versioning, replication, checksums, retention and restore |
| Supabase Auth | **FORTRESS IDENTITY** | IZAKHONO ONE identity/policy routes and FORTRESS | OIDC/OAuth, passkeys/MFA, sessions, service identities, tenant RBAC, SCIM path and audit |
| Supabase Realtime | **IZAKHONO STREAM** | ONE service contracts, Valkey and messaging foundations | Authenticated pub/sub, WebSocket/SSE, durable events, replay, ordering and tenant isolation |
| Sentry/monitoring | **IZAKHONO OBSERVABILITY** | HOST health, runtime receipts and Fortress audit | Metrics, logs, traces, SLOs, alert routing, incident records and evidence retention |

## Service boundaries

1. **IZAKHONO CONTROL** owns tenant, project, environment, service catalog, policy, release and infrastructure desired state.
2. **IZAKHONO CODE** owns canonical repositories, source snapshots and immutable revisions.
3. **IZAKHONO BUILDER / CI** turns an approved revision into a tested, signed, immutable OCI artifact.
4. **IZAKHONO DATA** provides tenant-scoped relational data, object storage, cache/queue, migrations, backup and recovery.
5. **FORTRESS** owns identity, authorization, secret envelopes, key rotation, audit and policy decisions.
6. **IZAKHONO DNS / EDGE** provide DNS, ingress, TLS, routing, cache and network protection.
7. **IZAKHONO DEPLOY / FUNCTIONS** schedule, deploy, observe, scale and roll back workloads on eligible execution substrates.
8. **IZAKHONO OBSERVABILITY** stores operational evidence and makes status queryable by the Command Centre.
9. **IZAKHONO ONE** is the operator/customer experience and service composition layer. It is not a single monolith that absorbs every engine.

All services expose versioned contracts, health/readiness endpoints, structured audit events, explicit data ownership and tested export paths. Service-to-service calls use scoped service identities and short-lived credentials. No client receives privileged database or provider secrets.

## Deployment and data sovereignty

- PostgreSQL is the relational system of record; application data remains portable SQL with documented migrations.
- Object storage uses S3-compatible APIs and tenant-specific keys/buckets. MinIO is an initial implementation candidate, not a permanent single-vendor lock.
- Auth is OIDC-compatible and uses exportable identity claims and documented migration paths.
- Realtime events use a documented event envelope and replay cursor.
- Builds produce OCI images and signed provenance; runtime hosts do not build arbitrary source as root.
- DNS zones and registrar delegation are separate. IZAKHONO can own zone serving without claiming ownership of parent registries or domain registrars.
- TLS private keys and provider credentials are encrypted and access-audited by FORTRESS.
- Every data service has encrypted backup, restore drills, retention and recovery objectives.
- External fallbacks are opt-in per workload, time-bounded, documented and removable without losing source or tenant data.

## Availability and network protection

Owning software does not by itself create global network capacity. Public DNS, edge routing, DDoS mitigation, power, transit, compute and physical failure domains must be provided by actual commissioned infrastructure or explicitly contracted transit/mitigation partners.

The target is multiple independent execution and edge failure domains, not one laptop or one NODE identity. Do not announce an owned global CDN, global DDoS protection or multi-region availability until independent PoPs, routing, traffic capacity and failover have been tested.

## Migration order

### Wave 0 — Inventory and ownership
- Enumerate every existing IZAKHONO project, data store, DNS zone, domain, secret, runtime and external dependency.
- Identify canonical sources and duplicates before migration.
- Export data and capture checksums, schemas, identity mappings, object manifests and DNS records.
- Freeze destructive changes during migration windows.

### Wave 1 — IZAKHONO DATA and FORTRESS
- Standardise PostgreSQL tenancy, RLS, migration ownership and database APIs.
- Complete object storage, auth, realtime and service identities.
- Implement backup/restore and key rotation drills.
- Migrate a non-critical internal workload first, then IZA-PAY staging and I-CONNECT staging.

### Wave 2 — IZAKHONO CODE, BUILDER and CI
- Make IZAKHONO's content-addressed repository service canonical.
- Build owned runners, OCI registry, reproducible pipelines and signed artifacts.
- Keep GitHub as an optional mirror until import/export and recovery tests pass.

### Wave 3 — IZAKHONO DNS and EDGE
- Commission at least two independent DNS failure domains.
- Validate delegation and DNSSEC with public resolvers.
- Establish owned ingress/TLS and WAF/rate-limit baseline.
- Use Cloudflare as a reversible secondary/edge fallback until owned capacity and mitigation are independently proven.

### Wave 4 — IZAKHONO DEPLOY and FUNCTIONS
- Deploy immutable artifacts to the owned HOST runtime.
- Add preview environments, background jobs, canary/blue-green rollout and rollback.
- Validate mobile, desktop, public HTTPS, health, performance and application acceptance.

### Wave 5 — Portfolio migration
- Move priority financial systems only after financial controls and data reconciliation pass.
- Then migrate revenue-generating sites, media workloads, education and internal applications in controlled waves.
- Keep external fallbacks available until each application has passed its own cutover and restore drill.

## Mandatory release gates

A service can be marked **implemented** only when code and automated tests demonstrate the capability. It can be marked **deployed** only when an identified owned runtime reports the release digest. It can be marked **production-ready** only when public routing, TLS, security, backup/restore, health, load and acceptance evidence exist. It can be marked **live** only after approved promotion and external verification.

Never:
- copy secrets into source, chat, tickets or logs;
- migrate production data without an export, checksum and tested restore;
- change nameservers or DNS records without an approved zone diff and rollback;
- claim DDoS or global edge protection based on a WAF configuration alone;
- make Supabase, Cloudflare or Vercel the canonical owner of IZAKHONO data or release state.

## Current verified operating boundary (2026-12-04)

- IZAKHONO Builder source contains HOST runtime baselines for PostgreSQL, MinIO, Valkey, Caddy and CoreDNS.
- Authoritative DNS source includes PowerDNS, zone-store, primary/secondary deployment and public cutover validation scripts.
- IZAKHONO ONE contains service contracts, runtime/control-plane routes, policy gates and database-security tests.
- IZAKHONO Super Cloud is explicitly described in its source as architecture/control-plane foundation in build.
- SentinelX currently reports zero connected execution hosts and no saved integrations. An enrolled owner laptop is offline; it is not a production runtime target.
- No owned public DNS delegation, owned public edge, independent multi-node runtime, production database restore drill or portfolio-wide owned cutover has been evidenced in this audit.

Therefore the correct status is **OWNED SOFTWARE FOUNDATIONS EXIST — PRODUCTION SOVEREIGN FABRIC NOT YET COMMISSIONED**. The next execution task is to complete and test the data/control plane and provisioner contracts, then commission approved independent execution capacity. Do not buy or activate paid capacity without cost approval.
