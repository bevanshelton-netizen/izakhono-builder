# IZAKHONO HOST — Owned Runtime v1

## Decision

IZAKHONO HOST is the production architecture target. The customer web runtime and platform control plane are IZAKHONO-owned software. They are not dependent on a third-party web-hosting platform.

**Owned-first. Externally reversible.**

## Planes

1. **Control plane** — customer, domain, site, billing, jobs and audit state.
2. **Edge plane** — IZAKHONO DNS, reverse proxy and TLS termination.
3. **Runtime plane** — isolated tenant/site runtimes assigned to IZAKHONO logical nodes.
4. **Data plane** — PostgreSQL, object storage and Valkey.
5. **Mail plane** — Postfix/Dovecot/Rspamd-class services with DKIM/SPF/DMARC and deliverability gates.
6. **Provisioner** — typed jobs: domain → DNS → site → SSL → mail → payment reconciliation → acceptance.
7. **FORTRESS** — secrets, identity, audit, rate limits, backups and recovery controls.

## Software baseline

- Native Node control-plane runtime at `runtime/control-plane`.
- Persistent site state and per-domain public document roots.
- Hostname-based native site serving.
- Caddy edge with on-demand public TLS admission.
- CoreDNS authoritative-DNS baseline.
- PostgreSQL, MinIO and Valkey service definitions with health checks.
- NODE01 logical software identity and runtime-provider adapter contract.
- Multi-node logical topology and role separation.
- Runtime smoke test and acceptance gates in CI.
- Runtime backup and controlled restore scripts.

## NODE01 identity boundary

NODE01 is a logical software node and stable identity in IZAKHONO's orchestration fabric. It is not a laptop, workstation, physical server, virtual machine, cloud instance or provider resource.

The owner laptop is an owner-side software workspace/console, not the NODE01 runtime and not a prerequisite for NODE01 to exist. Do not require the owner to power on, reconnect or expose a personal device to run the platform.

The execution substrate is a separate, replaceable resource selected and managed by the provider/runtime adapter. Its resource ID, locator, region, capacity and health evidence are recorded separately from NODE01. The logical identity and application state must survive replacement of that substrate.

## Promotion rule

A site is not called `live` until HTTPS, DNS and intended-content acceptance evidence all exist. A mail service is not called `live` until the full mail acceptance gate passes. NODE01 runtime promotion also requires a separately verified, recent provider binding; software CI success alone is not proof of live compute.

## Runtime activation

Runtime activation is an orchestration operation initiated by IZAKHONO's software control plane through an approved provider adapter. It is not a manual instruction to run commands on the owner's laptop.

The adapter must:
- resolve the approved provider account and target resource;
- keep credentials in the server-side secret store;
- create or select the execution resource only within approved cost, region and size limits;
- configure the owned runtime from versioned source and immutable release references;
- bind the resource to NODE01 without conflating their identities;
- verify health, public/private network paths, storage, TLS, backup and recovery;
- support idempotent retries, rollback and provider replacement.

Real resource creation, billing changes, public DNS changes and production promotion require explicit owner approval. No provider API credentials or secrets belong in Git.

## Verification vocabulary

- `planned`: design exists, no execution evidence.
- `queued`: provider/orchestration request accepted for processing.
- `running`: execution resource and workload are starting.
- `verified`: required health and acceptance evidence collected.
- `live`: customer-facing DNS, TLS and content checks pass.
- `failed` / `paused`: execution blocked or intentionally stopped.

No repository commit or CI result is treated as proof that a provider resource or public Internet path is live.
