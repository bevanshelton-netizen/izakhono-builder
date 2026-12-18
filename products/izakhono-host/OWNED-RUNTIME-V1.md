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

## Current software runtime status (2026-12-16)

- NODE01 is a logical software identity, registered as ready/healthy at runtime v1.0.0.
- The NODE01 heartbeat and allowlisted `node.inspect` job worker run through the existing scheduled IZAKHONO WebStart Edge Runtime worker. No laptop, workstation, SentinelX host or dedicated computer is required.
- WebStart site rendering runs through the IZAKHONO `webstart-site` Edge Function. `webstart-publish` and `webstart-generate` use that renderer instead of the Vercel renderer URL.
- A live HTTP smoke request to an intentionally nonexistent slug returned the expected 404 HTML response. This verifies that the public renderer endpoint is reachable; it does not verify a real customer-site publication.
- The WebStart `sites` table is currently empty, so there is no production website record to publish or use for a full HTML acceptance test.
- Public custom-domain routing, authoritative DNS delegation, certificate issuance and independent backup/restore remain separate acceptance gates.

The active application runtime is software-hosted on the existing online WebStart execution substrate. IZAKHONO owns the runtime code, identity, routing contract and application data model. The managed execution substrate is documented honestly as the current runtime provider; it is not described as owned physical hardware.

No repository commit or healthy heartbeat is treated as proof that a customer domain, public HTTPS site or multi-node physical cluster is live.
