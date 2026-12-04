# IZAKHONO CLOUD
## Owned cloud control plane — architecture and delivery baseline

**Owner:** IZAKHONO Africa (Pty) Ltd
**Status:** Engineering foundation only. Not deployed; not yet a production cloud provider.

IZAKHONO CLOUD is the IZAKHONO-owned alternative to a conventional cloud-provider control panel. It will let IZAKHONO and its customers provision, deploy, observe, secure and manage workloads through IZAKHONO-owned APIs and interfaces.

This foundation does not claim that IZAKHONO currently owns data-centre facilities, public IP address space, carrier links or production compute capacity.

## Ownership boundary
- IZAKHONO owns the control-plane source, API contracts, identity and access policy, tenant model, audit trail and product experience.
- IZAKHONO owns workload specifications, deployment definitions and portable infrastructure state.
- DNS orchestration integrates with the existing IZAKHONO authoritative DNS product.
- Compute providers are replaceable execution backends, not owners of the IZAKHONO product.
- Execution capacity may be IZAKHONO-operated hardware or an explicitly approved external provider. No external provider is mandatory.

## Product modules
1. Identity and tenancy: organisations, projects, members, service identities, RBAC and scoped API credentials.
2. Compute: instances, lifecycle, image catalogue, CPU/RAM/disk profiles, placement and provider adapters.
3. Network: private networks, subnets, firewall policy, IP allocation and attachment. Public IP/carrier capacity requires verified upstream or IZAKHONO-owned network resources.
4. Storage: volumes, snapshots, object storage interface, backup policy and restore jobs.
5. DNS: zone and record orchestration against IZAKHONO authoritative DNS. No registrar or nameserver changes without an approved change plan.
6. Images and registry: immutable image references, artifact provenance, scanning hooks and controlled distribution.
7. Deployments: declarative releases, health checks, environment separation and rollback.
8. Observability: metrics, logs, events, health and usage metering.
9. Billing and quotas: internal usage ledger, quota enforcement, plans and invoices. Payment collection is a separate integration.
10. Security: MFA-ready identity, least privilege, secrets isolation, signed audit events, encryption, backups and break-glass controls.

## Architecture principles
- API-first, provider-neutral and portable; separate control plane from workload data plane.
- Desired-state operations with idempotency keys and asynchronous operation records.
- Every mutation is tenant-scoped, authorised, quota-checked, audited and observable.
- Secrets are write-only and never returned in API responses or logs.
- Destructive operations require explicit confirmation and retention/backup checks.
- No silent production cutover. DNS, mail, ingress and customer traffic changes require reviewed change plans.
- No paid backend provisioning without explicit owner approval and budget.

## Initial API surface
See openapi.yaml for the first contract: health, organisations, projects, compute instances, asynchronous operations and usage.

## Delivery sequence
**Milestone 0 — foundations:** freeze API/resource model; authentication, authorisation, tenant isolation, audit and idempotency; mock compute adapter; deterministic tests; threat model and backup/restore runbooks.

**Milestone 1 — private control plane:** deploy only to a verified IZAKHONO-controlled or explicitly approved runtime; owner-only console, projects, quotas, operations and usage. No public customer provisioning before security review.

**Milestone 2 — compute/network adapters:** adapters behind capability interfaces; verify lifecycle, failure handling, quotas, metering and cleanup. Every provider remains optional and removable.

**Milestone 3 — owned capacity:** enrol and validate IZAKHONO-operated compute, network and storage; add scheduling, capacity accounting, redundancy and disaster recovery. Do not advertise high availability until demonstrated.

**Milestone 4 — customer cloud:** tenant onboarding, plans, metering, support and customer terms; public API and service commitments only after security and resilience testing.

## Explicit non-goals for this change
- No Hetzner purchase or any other provider purchase.
- No paid resource creation.
- No DNS, MX, nameserver, firewall exposure or production route changes.
- No claims of production readiness, data-centre ownership or service availability.
- No provider secrets in source control.

## Acceptance criteria
- OpenAPI contract validates.
- Tests cover authentication, tenant isolation, authorisation, idempotency, quota denial, audit and operation state transitions.
- Mock adapter creates, reads, stops and deletes simulated instances without external calls.
- Provider adapters cannot bypass policy, quotas or audit.
- Destructive calls require confirmation and are idempotent.
- CI passes before merge; deployment remains a separate verified step.