# IZAKHONO HOST CLOUD — Server Fleet Reference Architecture

Status: design baseline; no servers provisioned by this document.

## Objective

Design a complete, expandable server estate for IZAKHONO's own platforms and future hosted customers. Build logical roles and automation first. Physical capacity is added only when measured demand, resilience requirements and approved budgets justify it.

There is no finite list of servers that can cover every future workload. This reference architecture defines reusable server pools and service roles that can scale horizontally, move between providers, or be hosted on IZAKHONO-owned hardware.

## Identity boundary

- NODE01 is software identity and runtime identity, never a server.
- Every execution host has a separately issued infrastructure identity.
- Runtime bindings map a release digest and software identity to one or more verified execution environments.
- Provider IDs, IPs, hostnames and DNS records are replaceable locators.
- No host is authoritative merely because an agent is enrolled or a VM exists.

## Logical server pools

| Pool | Role | Initial posture | Scale trigger |
|---|---|---|---|
| Edge / ingress | TLS termination, reverse proxy, WAF integration, routing | Managed or small redundant pair | Traffic, availability and regional needs |
| Control plane | API, orchestration, scheduler, reconciliation, owner console | Small isolated service pool | Queue depth, API latency, availability |
| Identity / FORTRESS | OIDC, MFA, policy decisions, secret broker, audit | Isolated, tightly restricted | Authentication load and security boundary |
| Compute | Customer VMs and application execution | Provider-neutral capacity pool | Approved demand and utilization |
| Database | PostgreSQL primary/replicas, migrations, backups | Managed or isolated database service | IOPS, storage, connections, recovery objectives |
| Cache / queue | Valkey/Redis-compatible cache, durable job queue | Isolated service pool | Queue lag, memory and throughput |
| Object storage | S3-compatible objects, backup archives, artifacts | Durable object store with versioning | Retention and data volume |
| DNS | Public authoritative DNS plus private recursive/service DNS | Redundant DNS provider/instances | Query volume and geographic resilience |
| Observability | Metrics, logs, traces, alerting and status | Separate telemetry plane | Retention, ingestion and query load |
| Build / CI | Build workers, image registry, artifact signing | Ephemeral isolated workers | Build queue and release frequency |
| Backup / recovery | Backup orchestration, immutable copies, restore testing | Separate failure domain | RPO/RTO and data growth |
| Network services | VPN, private overlay, NAT, firewall, load balancing | Segmented network services | Tenant and site count |
| Mail / notifications | Transactional mail relay, bounce processing, webhooks | External provider adapter initially | Deliverability and volume |

## Initial deployment cells

Do not create one VM for every row on day one. The initial cell should use a small number of isolated failure domains:
1. Control cell: edge, API/control services and owner console.
2. Data cell: PostgreSQL, queue/cache and object-storage gateway, with independent backups.
3. Workload cell: tenant workloads, isolated from control and identity planes.
4. Security/telemetry cell: FORTRESS audit, monitoring and alerting with restricted access.

The exact number and size of instances is selected after inventory, cost and workload assessment. A production topology may require multiple nodes per critical role; this is not implied by the initial development topology.

## Isolation and trust

- Separate management, control, data, tenant and public ingress networks.
- Default-deny inbound firewall; expose only required ports.
- Private database/cache/queue endpoints; never publish them to the public internet.
- Workload tenants cannot reach host management interfaces or other tenants.
- Administrative access uses MFA, short-lived credentials and audited break-glass.
- Agents run least privilege; no default passwordless sudo.
- Secrets are injected at runtime from FORTRESS and are never baked into images.
- Images are versioned, scanned, signed and pinned by digest.
- Backups are encrypted, access-controlled and tested by restore.

## Capacity and lifecycle policy

Every resource has an owner, environment, purpose, service tier, cost centre, data classification, backup policy, expiry/review date and approved spend ceiling.

Autoscaling is bounded by explicit maximum counts and spend limits. No unbounded scale-out, automatic premium upgrades or silent overage. Capacity additions require fresh price data and approval.

## Resilience targets

Define service-specific RPO/RTO before production launch. At minimum:
- control-plane state is backed up and restorable;
- customer data is stored independently from compute lifecycle;
- infrastructure can be rebuilt from versioned configuration;
- provider outage does not erase tenant identity, billing or resource history;
- DNS and identity recovery paths are documented and tested.

## Provisioning sequence

1. Discover existing IZAKHONO-owned capacity and connected provider accounts.
2. Validate ownership, region, account limits, network reachability and costs.
3. Select a minimal topology and produce a full recurring/one-off cost preview.
4. Obtain explicit owner approval for billable resources.
5. Provision through idempotent jobs and record private provider locators.
6. Harden hosts, enroll monitoring, apply firewall and backup policies.
7. Run acceptance tests, including restore and security checks.
8. Create runtime bindings only after independent host verification.

## Explicit non-goals

This design does not claim ownership of data centres, reserve unlimited capacity, register domains, publish DNS, create cloud servers or authorize recurring spend. Those are separate verified operations.
