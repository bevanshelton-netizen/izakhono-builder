# IZAKHONO AUTONOMY STACK

**Owner directive: LOCKED.** Build missing infrastructure as IZAKHONO-owned, portable platform services and use those services across IZ Network products. KORA GLOBAL is a separately isolated application workload on IZAKHONO; it must not acquire a separate permanent hosting foundation.

Goal: make IZAKHONO increasingly owner-controlled while keeping safe fallbacks and avoiding false claims of independence before each layer is proven on an owner-controlled runtime.

## Core autonomy layers

| Layer | Product | Platform responsibility |
| --- | --- | --- |
| Source control & developer platform | IZAKHONO CODE | Repositories, editor, issues, PRs, CI/CD |
| Build & application generation | IZAKHONO BUILDER | Product generation and deployment orchestration |
| Runtime host | IZAKHONO NODE / HOST | Portable workload identity, admission and execution |
| Control plane | IZAKHONO CONTROL | Owner operations, provisioning and node control |
| Core platform services | IZAKHONO CORE | Shared platform primitives and service contracts |
| AI workspace | IZAKHONO WORK | Owner-controlled AI workspace |
| Payments | IZAKHONO PAY | Non-custodial payment orchestration |
| Subscription access | IZAKHONO ACCESS | Paid entitlements and subscriber access |
| Security | SHELTON FORTRESS | Security policy, events and protective controls |
| Product applications | KORA GLOBAL and other IZAKHONO products | Isolated revenue-generating workloads |

These product boundaries do not imply every service is already deployed or production-accepted. See the status gates below.

## Locked architecture rules

1. IZAKHONO is the shared infrastructure control plane and operator for IZ Network products.
2. Each product has a separate workload identity, secrets, data boundary, storage namespace, domain routes, audit trail, resource quotas and cost attribution.
3. Product code, customer/partner/financial records, media metadata, DNS configuration, secrets, backups and audit history remain under the owner's operational control and must be exportable.
4. Prefer open standards and self-hostable components. Every external provider must sit behind a replaceable adapter; no provider may become the unreplaceable owner of product data or business logic.
5. No permanent production dependency on Vercel, Supabase, Cloudflare Stream, a hosted AI API, or any single SaaS provider. Existing integrations may remain temporarily during a measured migration.
6. No credentials, tokens, private keys or real secrets in source control, issues or chat.
7. Build and test software freely in source control. Do not trigger paid resource creation, provider enrollment or recurring spend until the exact resource, price, billing term and account have been verified and recorded.
8. A service is not "operational" because a design, manifest, CI test or configuration exists. It is operational only after deployment to an owner-controlled runtime, real end-to-end verification, security review, backup/restore proof and documented acceptance.
9. Do not claim unlimited capacity. Measure compute, storage, bandwidth, media egress, concurrency and cost.

## Shared platform foundations to build

1. **IZAKHONO ID** — user identity, login, MFA, device trust, service identities and scoped authorization.
2. **IZAKHONO DATA** — owner-controlled PostgreSQL, object storage, migrations, tenant isolation, replication policy and export.
3. **IZAKHONO EDGE** — DNS/TLS, reverse proxy, routing, rate limiting, WAF policy and private service ingress.
4. **IZAKHONO OBSERVE** — central logs, metrics, traces, uptime checks, alerts and audit evidence.
5. **IZAKHONO MAIL** — transactional email abstraction, delivery events, suppression handling and replaceable provider adapters.
6. **IZAKHONO VAULT** — secret storage, encryption, access policies, audit and key rotation.
7. **IZAKHONO QUEUE** — durable jobs, schedules, worker leases, idempotency, bounded retries and dead-letter handling.
8. **IZAKHONO BACKUP** — encrypted independent backups, retention, integrity checks and tested restoration.
9. **IZAKHONO DESK** — support tickets, CRM-lite and subscriber/customer operations.
10. **IZAKHONO ANALYTICS** — product, revenue, funnel and cohort reporting from verified records.
11. **IZAKHONO MEDIA** — media ingest, transcode, origin storage, HLS/DASH packaging and delivery for KORA/ALLEGRO.
12. **IZAKHONO AI GATEWAY** — provider-neutral model routing with owner-hosted inference as default; optional external models are replaceable adapters.

## Implementation direction

Technology choices are candidates until pinned, tested and accepted:

- Linux cloud compute; rootless OCI workloads with explicit host/kernel enforcement.
- PostgreSQL for transactional system-of-record data.
- S3-compatible object storage for files and media, with tested export/migration.
- OpenBao-compatible secrets management.
- Caddy/Traefik-class reverse proxy with explicit DNS/TLS and edge policy.
- Prometheus/OpenTelemetry with Grafana/Loki-compatible metrics, logs and traces.
- Valkey/Redis-compatible queue/cache where appropriate; durable job state must not rely on ephemeral cache alone.
- FFmpeg and standards-based HLS/DASH media packaging; select ingest/origin components after documenting contribution protocols, rights, bitrate and concurrency requirements.
- Owner-hosted inference behind IZAKHONO AI Gateway.
- Production images pinned to registry-verified immutable SHA-256 digests. Mutable tags and placeholder digests are prohibited in live releases.

## KORA GLOBAL workload contract

KORA runs as an isolated workload on IZAKHONO and consumes shared IZAKHONO service contracts for identity, data, storage, secrets, edge, observability, queues, backups, AI and media. KORA retains its product code, brand, rights records, channel catalogue, partner relationships, viewer/customer data and commercial records. No cross-product access is allowed without explicit scoped authorization.

## Build and acceptance sequence

### Foundation A — real runtime host (current blocker)

Complete HOST's real rootless OCI host verifier, exact disk-quota provisioner, enforced network-isolation evidence, independent backup/restore provider and real-engine conformance on an approved cloud host. PR #818 is a draft: its Podman CLI bridge is a transport implementation, not an approved production engine. Keep production admission fail-closed until actual host evidence passes.

### Foundation B — identity, vault and edge

Implement user/service identity, MFA, scoped authorization, secrets/key rotation, private ingress, DNS/TLS, rate limiting and edge policy.

### Foundation C — data and recovery

Implement PostgreSQL as system of record, S3-compatible object storage, migrations, tenant isolation, encryption, replication policy, independent backups and restore drills.

### Foundation D — operations

Implement durable queue/scheduler, worker leases, idempotency, bounded retries, dead-letter handling, central observability, incident alerts and audit logs.

### Foundation E — business services

Implement transactional mail, support/CRM, analytics, AI gateway and IZAKHONO PAY/ACCESS integration boundaries.

### Foundation F — media

Implement ingest and contribution protocols, FFmpeg transcoding, HLS/DASH packaging, origin/object storage, edge delivery, channel scheduling/EPG, stream monitoring and bandwidth/cost telemetry. Test actual bitrate, concurrency, latency, regional egress and cost before claiming capacity.

## Current verified status (2026-11-29)

- infra/contabo/ contains a cloud runtime-fabric design, bootstrap, Compose stack, deployment script and read-only inventory helper. Its README explicitly labels it design + configuration only.
- The Contabo inventory helper is GET-only. No live account inventory or provisioned host has been established in this work.
- The Contabo Compose stack currently defines PostgreSQL, Redis, Qdrant and optional Open WebUI. It is not yet the complete shared platform foundation.
- HOST PR #818 adds OCI admission policy and a Podman CLI bridge with deterministic tests. The PR itself states that host verification, exact disk quota, enforced network isolation, independent backup/restore, approved target connection and real-engine acceptance remain outstanding.
- A successful CI run is not proof of owner-host production operation.
- KORA issue #840 tracks hosting KORA on IZAKHONO. Platform-foundations issue #841 tracks the shared missing services.

## Operational safety

- Automate read-only monitoring, reporting, routine reconciliation and safe reversible retries.
- Require authorized human approval for external communications, contracts, rights grants, public publishing, spend, payouts, refunds, legal commitments and public launch.
- All automation must be durable, restart-safe, idempotent, observable and auditable.
- Backups must be encrypted, outside the source failure domain, integrity-checked and successfully restored in drills.
- No public production activation until runtime, security, data, backup/restore, domain, media and operational acceptance passes.

## Subscriber promise

Where a plan is sold as unlimited, it means no artificial message/session credit meter while the subscription is active. It does not mean infinite hardware, storage, bandwidth or media capacity. Fair-use, abuse prevention, safety, legal restrictions and real resource limits still apply.

## AI independence rule

IZAKHONO commercial products must not require any particular OpenAI account, API key, hosted inference endpoint, usage quota or SDK dependency. Owner-hosted inference is the default production architecture; external models may be used only through replaceable adapters.
