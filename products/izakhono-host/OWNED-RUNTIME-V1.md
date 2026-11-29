# IZAKHONO HOST — Owned Runtime v1

## Decision

IZAKHONO HOST is the production architecture target. The customer web runtime is owned by IZAKHONO and is not dependent on a third-party web-hosting platform.

**Owned-first. Externally reversible.**

## Planes

1. **Control plane** — customer, domain, site, billing, jobs and audit state.
2. **Edge plane** — IZAKHONO DNS, reverse proxy and TLS termination.
3. **Runtime plane** — isolated tenant/site runtimes across IZAKHONO nodes.
4. **Data plane** — PostgreSQL, object storage and Valkey.
5. **Mail plane** — Postfix/Dovecot/Rspamd-class services with DKIM/SPF/DMARC and deliverability gates.
6. **Provisioner** — typed jobs: domain → DNS → site → SSL → mail → payment reconciliation → acceptance.
7. **FORTRESS** — secrets, identity, audit, rate limits, backups and recovery controls.

## Software baseline completed

- Native Node control-plane runtime at `runtime/control-plane`.
- Persistent site state and per-domain public document roots.
- Hostname-based native site serving.
- Caddy edge with on-demand public TLS admission.
- CoreDNS authoritative-DNS baseline.
- PostgreSQL, MinIO and Valkey service definitions with health checks.
- One-command NODE01 bootstrap/activation path.
- Multi-node topology and role separation.
- Node preflight verification script.
- Runtime smoke test in CI.
- Runtime backup and controlled restore scripts.
- Existing HOST application control plane and provider adapters remain replaceable orchestration components.

## Cluster model

The platform is not constrained to one machine. Multiple owned nodes can carry CONTROL, EDGE, DNS, RUNTIME, DATA, MAIL, BACKUP and FORTRESS roles. See `CLUSTER-NODE-ROLES.md`.

## Promotion rule

A site is not called `live` until HTTPS, DNS and intended-content acceptance evidence all exist. A mail service is not called `live` until the full mail acceptance gate passes.

## Cloud execution-host activation gate

The software architecture and Contabo deployment package exist, but no SentinelX-managed execution host is currently enrolled and no cloud compute integration is connected. The Contabo `plus8` record remains `PROVISIONABLE`; it is not evidence of a purchased or running VPS. No VM has been created.

The next infrastructure step is to connect an existing owner-controlled cloud VPS or obtain explicit approval for a new cloud resource, including its provider, size, region and recurring cost. This does not require the user to buy or dedicate a personal physical computer. Only after the cloud host is identified and its administrative authority verified may the preflight, bootstrap and release process run.

Remaining acceptance evidence includes Docker/runtime activation, public IPv4/IPv6 reachability, TCP/UDP 53 where delegated, ports 80/443, public DNS delegation, trusted HTTPS, backup/restore, mail acceptance, FORTRESS controls and end-to-end customer QA.

No repository commit, logical NODE01 identity or provisionable infrastructure manifest is treated as proof that a cloud execution host or public Internet path is live.
