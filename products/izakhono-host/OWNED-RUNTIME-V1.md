# IZAKHONO HOST — Owned Runtime v1

## Decision

IZAKHONO HOST is the owned-first production architecture target. The customer web runtime is designed to be operated by IZAKHONO and is not architecturally dependent on a third-party web-hosting platform.

**Owned-first. Externally reversible.**

## Planes

1. **Control plane** — customer, domain, site, billing, jobs and audit state.
2. **Edge plane** — IZAKHONO DNS, reverse proxy and TLS termination.
3. **Runtime plane** — isolated tenant/site runtimes across separately managed execution environments.
4. **Data plane** — PostgreSQL, object storage and Valkey.
5. **Mail plane** — Postfix/Dovecot/Rspamd-class services with DKIM/SPF/DMARC and deliverability gates.
6. **Provisioner** — typed jobs: domain → DNS → site → SSL → mail → payment reconciliation → acceptance.
7. **FORTRESS** — secrets, identity, audit, rate limits, backups and recovery controls.

## Software baseline

The repository contains software implementations and configuration for the following baseline. Their presence in source control is not, by itself, evidence that they are running in a production environment:

- Native Node control-plane runtime at `runtime/control-plane`.
- Persistent site state and per-domain public document roots.
- Hostname-based native site serving.
- Caddy edge with on-demand public TLS admission.
- CoreDNS authoritative-DNS baseline.
- PostgreSQL, MinIO and Valkey service definitions with health checks.
- NODE01 software bootstrap/activation path.
- Multi-environment topology and role separation.
- Runtime preflight verification script.
- Runtime smoke test in CI.
- Runtime backup and controlled restore scripts.
- Replaceable HOST application control plane and provider adapters.

## Cluster model

The architecture is not constrained to one execution environment. Separately managed environments may carry CONTROL, EDGE, DNS, RUNTIME, DATA, MAIL, BACKUP and FORTRESS roles. NODE01 remains the logical software identity and is never a machine, host or infrastructure resource. See `CLUSTER-NODE-ROLES.md` and [the NODE01 identity standard](../../architecture/NODE01-IDENTITY-STANDARD.md).

## Software-only development

Development, static analysis, automated tests, packaging, security checks and reproducible CI validation must continue using available repository tooling and cloud CI environments. These activities do not require the user to own or supply a physical machine.

Do not block software engineering on physical infrastructure availability. Do not claim a runtime is deployed or continuously executing unless there is current, verifiable runtime evidence. Do not invent a host binding or imply that infrastructure has been provisioned.

## Promotion rule

A site is not called `live` until HTTPS, DNS and intended-content acceptance evidence all exist. A mail service is not called `live` until the full mail acceptance gate passes.

## Production activation gate

Production activation is a later, separately authorised operational stage. It requires a verified and authorised execution environment, public network reachability, DNS delegation, trusted TLS, backup and restore evidence, mail acceptance where applicable, FORTRESS controls and end-to-end customer QA.

**Current operational constraint:** no physical execution machine has been supplied or connected. This does not prevent software development, repository work, automated testing or cloud-CI validation. It does mean that public runtime activation and physical-network acceptance must remain explicitly unverified until an appropriate execution environment is independently available and authorised.

No repository commit or CI result is treated as proof that a physical node or public Internet path is live.
