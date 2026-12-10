# IZAKHONO HOST CLOUD — Architecture v1

## Product decision

IZAKHONO HOST CLOUD is IZAKHONO's own cloud platform: a customer-facing infrastructure service with its own identity, console, API, provisioning control plane, resource catalogue, metering, billing, support and security governance.

It is not a Hetzner reseller skin. Hetzner may be one replaceable upstream capacity provider during the initial bootstrap phase. The customer contract, account model, product catalogue, resource lifecycle, audit history and platform control plane belong to IZAKHONO.

**Owned-first. Provider-neutral. Externally reversible.**

## Product boundary

IZAKHONO owns:
- customer and organisation accounts, roles and access policy;
- projects, environments, networks, resource inventory and lifecycle state;
- public console, API, CLI contract and documentation;
- product catalogue, plans, quotas, pricing and invoices;
- usage records, metering, cost allocation and customer-facing statements;
- provisioning orchestration, policy checks, audit events and support workflows;
- FORTRESS integration, secrets policy, backups, recovery and incident controls;
- provider adapters and migration/export workflows.

Capacity providers supply replaceable infrastructure primitives:
- compute hosts and virtual machines;
- block/object storage capacity;
- networking, IP transit and data-centre facilities;
- optional managed DNS, DDoS protection and edge capacity.

Provider credentials remain server-side and are never exposed to tenants or browser clients.

## Logical separation

- NODE01 is the stable IZAKHONO software identity.
- IZAKHONO HOST CLOUD is the cloud platform/control plane.
- An execution environment is a separately identified and replaceable infrastructure resource.
- A runtime binding explicitly maps software to a verified execution environment.
- Provider resource IDs and hostnames are locators/metadata, never software identities.

## Platform planes

1. **Experience plane:** customer console, owner console, API, CLI and docs.
2. **Identity plane:** organisations, users, roles, MFA, sessions and service identities.
3. **Control plane:** projects, resource catalogue, desired state, jobs, orchestration and inventory.
4. **Provider adapter plane:** provider-neutral interface with isolated adapters (initial adapter can be Hetzner Cloud); later adapters can include other VPS, bare-metal, colocation and IZAKHONO-owned capacity.
5. **Compute plane:** VM lifecycle, images, sizes, SSH-key references, placement and health.
6. **Network plane:** private networks, firewall policy, public IP allocation, DNS and load balancing.
7. **Storage plane:** volumes, snapshots, object storage, backup policies and restore workflows.
8. **Metering and commercial plane:** plans, quotas, usage events, cost ledger, pricing, invoices and payment reconciliation.
9. **Security plane — FORTRESS:** secrets, privileged-action approvals, immutable audit trail, rate limits, abuse controls, vulnerability response and recovery.
10. **Operations plane:** health, logs, metrics, alerting, incident management, capacity and provider reconciliation.

## V1 launch scope

V1 is a controlled cloud console, not a claim that IZAKHONO owns a data centre.

- Organisation and project management.
- Owner/admin and tenant roles.
- Compute catalogue with provider-neutral size/image/region records.
- VM create, list, inspect, reboot, power on/off and destroy workflows.
- Explicit confirmation and cost preview before billable provisioning.
- Provider resource reconciliation and drift reporting.
- Resource tags, labels and audit history.
- Usage ledger and plan quota enforcement.
- Customer-visible resource status and invoices/usage summaries.
- FORTRESS policy gates and encrypted provider credentials.
- Exportable resource inventory and migration metadata.

## Later product stages

- Managed Kubernetes/container clusters.
- Managed databases and cache services.
- Object and block storage products.
- Private networking, VPN, firewall and load balancers.
- DNS, certificates, backup vaults and disaster recovery.
- Bare-metal servers and dedicated racks.
- Colocation and owned data-centre capacity.
- Regional availability zones and multi-provider failover.
- Marketplace and partner capacity exchange.

## Non-negotiable controls

- No paid resource creation without an explicit, recorded approval of the price and billing period.
- No destructive action without a separate confirmation.
- Tenant isolation at every API and data boundary.
- Least privilege; no default passwordless root access for automation agents.
- Secrets are encrypted at rest, redacted from logs and never returned to clients.
- Idempotency keys on all mutating provisioning requests.
- Every action records actor, tenant, project, resource, policy decision, timestamp and outcome.
- Provider outage must not erase IZAKHONO's customer records or resource history.
- Every resource has a provider-neutral identity plus a private provider locator.
- Public-live status requires real external acceptance tests, not a successful code commit.

## Commercial model

IZAKHONO defines its own product SKUs, plans, quotas and retail prices. Upstream capacity cost is recorded separately from customer retail price. Gross margin, tax, payment fees, support costs and backup/network costs must be visible to the owner before a SKU is published.

No customer-facing price is published until its underlying capacity, included usage, overage policy, tax treatment and support scope are costed and approved.

## Initial delivery strategy

1. Build the IZAKHONO-owned control plane and console against a provider-neutral mock driver.
2. Add a real provider adapter only after account connection and inventory inspection.
3. Start with the smallest viable, costed capacity footprint and no automatic scale-out.
4. Validate provisioning, metering, backups, restore and deletion.
5. Invite internal workloads first; then controlled design partners.
6. Add alternative providers and owned capacity without changing the customer API.

## Readiness language

- **Designed:** architecture and contracts documented.
- **Implemented:** code exists and passes defined tests.
- **Connected:** provider credentials verified and account inventory inspected.
- **Provisioned:** a real resource exists and its locator is verified.
- **Operational:** health, monitoring, backup/restore and security gates pass.
- **Public beta/live:** external acceptance, commercial terms and support gates pass.

Do not use these states interchangeably.
