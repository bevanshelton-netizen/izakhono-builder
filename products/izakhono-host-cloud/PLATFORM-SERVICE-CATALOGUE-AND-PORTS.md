# IZAKHONO HOST CLOUD — Platform Service Catalogue and Port Policy

Status: logical service catalogue; not a firewall change request.

## Core service catalogue

| Service | Purpose | Exposure |
|---|---|---|
| Edge gateway / reverse proxy | Public TLS ingress and routing | Public 443; 80 only for redirect/ACME where approved |
| Customer console | Cloud dashboard | Through edge only |
| Owner console | Privileged platform administration | Private access, MFA |
| Public API gateway | Versioned customer API | Through edge only |
| Control-plane API | Internal orchestration | Private service network |
| Job workers / scheduler | Provisioning and reconciliation | Private service network |
| PostgreSQL | Durable platform state | Private only |
| Valkey/cache | Cache, rate-limit and ephemeral coordination | Private only |
| Durable queue | Provisioning and webhook jobs | Private only |
| Object storage | Images, artifacts, backups and customer objects | Private endpoints; public access policy per bucket |
| Public DNS adapter | Customer authoritative zone operations | Provider API egress; no public inbound DNS unless IZAKHONO operates authoritative servers |
| Private recursive DNS | DNS resolution for trusted networks | Private resolver access only |
| Internal DNS discovery | Service discovery | Private cluster/network only |
| FORTRESS identity | OIDC, MFA, policy and session controls | Public auth endpoints through edge; admin private |
| FORTRESS secrets | Secret broker and key-management integration | Private only |
| Audit service | Append-only security and action records | Private write; scoped read |
| Observability | Metrics, logs, traces and alerting | Private only |
| Backup controller | Schedules, retention and restore tests | Private only |
| Image registry | Signed container images | Authenticated; build/workload scoped |
| Build workers | CI and release builds | Ephemeral, isolated |
| Mail/webhook relay | Transactional messages and signed events | Provider adapter egress; webhook ingress through edge |

## Network exposure policy

Only explicitly approved public services are exposed. The default public surface is TCP 443. TCP 80 is optional for HTTP-to-HTTPS redirect and certificate validation. Public authoritative DNS would require TCP/UDP 53 and separate hardening, capacity and abuse controls; do not expose it merely because DNS is part of the product.

Never expose public:
- PostgreSQL (5432), Valkey/Redis (6379), queue broker ports, Docker socket/API, object-store administration, internal metrics, private resolver endpoints, host SSH or internal control-plane ports.
- SSH (22) should be disabled from public networks by default; use private management access and time-limited break-glass where required.

## Build order

1. API/console + identity integration and mock provider.
2. PostgreSQL schema, job queue, audit and idempotency.
3. Provider adapters and resource reconciliation.
4. Private DNS and network policy.
5. Public DNS customer API backed by verified provider integration.
6. Storage, backups, restore and observability.
7. Customer billing, support and status surfaces.
8. Additional services only when product demand and operational ownership exist.

## Availability and redundancy

Critical services need independent failure domains and tested restore/failover procedures before public launch. Avoid premature multi-region complexity: begin with explicit backup/restore and documented recovery, then add replicas and regional failover against measured RTO/RPO.

## Cost governance

Every service has a capacity owner, cost centre, retention policy, security classification, health checks and budget ceiling. Resource counts are demand-driven; there is no automatic provisioning of a speculative fleet.
