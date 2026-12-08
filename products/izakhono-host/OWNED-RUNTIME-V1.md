# IZAKHONO HOST — Owned Runtime v1

## Decision

IZAKHONO HOST is the owned-first production architecture target. The customer web runtime is designed to be owned by IZAKHONO and is not dependent on a third-party web-hosting platform.

**Owned-first. Externally reversible.**

NODE01 is a software-defined logical platform role. It is not a physical server, laptop or fixed execution host. Approved physical or virtual execution hosts supply replaceable runtime capacity.

## Planes

1. **Control plane** — customer, domain, site, billing, jobs and audit state.
2. **Edge plane** — IZAKHONO DNS, reverse proxy and TLS termination.
3. **Runtime plane** — isolated tenant/site runtimes across approved execution hosts.
4. **Data plane** — PostgreSQL, object storage and Valkey.
5. **Mail plane** — Postfix/Dovecot/Rspamd-class services with DKIM/SPF/DMARC and deliverability gates.
6. **Provisioner** — typed jobs: domain → DNS → site → SSL → mail → payment reconciliation → acceptance.
7. **FORTRESS** — secrets, identity, audit, rate limits, backups and recovery controls.

## Software architecture baseline

Repository code defines the control plane, native site runtime, Caddy edge, CoreDNS authoritative-DNS baseline, PostgreSQL/MinIO/Valkey service definitions, logical node topology, preflight, smoke tests, backup and restore paths. These are software components and deployment definitions, not proof of an activated production cluster.

Private `izakhono` DNS service records are generated from `products/izakhono-domain/service-endpoints.json`. A service remains unallocated until HOST records a verified endpoint allocation with execution-host identity and acceptance evidence. The standalone resolver is not yet integrated with the private WireGuard overlay.

## Cluster model

The platform is not constrained to one machine. Multiple approved execution hosts can carry CONTROL, EDGE, DNS, RUNTIME, DATA, MAIL, BACKUP and FORTRESS roles. See `CLUSTER-NODE-ROLES.md`.

## Promotion rule

A site is not called `live` until HTTPS, DNS and intended-content acceptance evidence all exist. A mail service is not called `live` until the full mail acceptance gate passes. DNS service allocations are not treated as live merely because an A record or inventory entry exists.

## Physical activation gate

Execution-host capacity must be inventoried and verified independently before activation. The repository alone does not establish that required nodes are available. Each execution host needs an immutable resource identity, ownership and administrative authority, region/failure domain, capacity, public/private network reachability, firewall, FORTRESS authorisation, backup and recovery plan, and approval evidence.

Production activation additionally requires Docker/runtime preflight, public IPv4/IPv6 reachability where needed, TCP/UDP 53 only for approved public DNS authority, ports 80/443 for public edge, DNS delegation, trusted HTTPS, backup/restore, mail acceptance, FORTRESS controls and end-to-end customer QA.

No repository commit is treated as proof that a physical node, service endpoint or public Internet path is live.
