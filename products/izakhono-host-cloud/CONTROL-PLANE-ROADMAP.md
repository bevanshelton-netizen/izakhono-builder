# IZAKHONO HOST CLOUD — Control Plane Roadmap

## Workstream A — Foundation

- [ ] Establish cloud domain model: organisation, user, project, environment, resource, provider account, region, size, image, network, volume, snapshot, usage event, invoice and job.
- [ ] Define tenant-scoped authorization and role matrix.
- [ ] Define provider-neutral resource IDs and private provider locator fields.
- [ ] Define typed job state machine, retries, idempotency and reconciliation.
- [ ] Define audit event schema and FORTRESS policy hooks.
- [ ] Define secrets interface; credentials never enter source control or client-side state.

## Workstream B — Provider abstraction

- [ ] Define ComputeProvider interface: listRegions, listSizes, listImages, listInstances, createInstance, getInstance, power, reboot, deleteInstance.
- [ ] Define StorageProvider interface for volumes, snapshots and object storage.
- [ ] Define NetworkProvider interface for private networks, firewalls and public IPs.
- [ ] Implement deterministic mock provider for tests and UI development.
- [ ] Implement provider adapter contract tests.
- [ ] Add Hetzner Cloud as an optional first capacity adapter only after account connection.
- [ ] Add a second adapter before claiming provider independence in production.

## Workstream C — Owner console

- [ ] Provider account connection status (never expose token).
- [ ] Capacity inventory, region/size/image catalogue and price normalization.
- [ ] Cost preview, approval record and spend ceiling.
- [ ] Provisioning jobs, resource inventory and reconciliation.
- [ ] Audit log and security policy outcomes.
- [ ] Usage and gross-margin dashboard.
- [ ] Incident, backup and restore status.

## Workstream D — Customer console and API

- [ ] Organisation onboarding and project creation.
- [ ] Compute catalogue and resource creation wizard.
- [ ] Instance list, detail, power and deletion flows.
- [ ] API keys with scoped permissions, rotation and revocation.
- [ ] Resource tags, metadata, export and migration manifest.
- [ ] Customer usage view, invoices and support entry point.

## Workstream E — Commercial controls

- [ ] SKU catalogue with capacity cost, retail price, tax, payment fees and margin.
- [ ] Quotas and hard spend caps.
- [ ] Usage event ingestion and deduplication.
- [ ] Billing period and proration rules.
- [ ] Payment reconciliation before paid plan activation.
- [ ] Suspend/notify policy with customer notice and recovery window.
- [ ] No unapproved overage charges.

## Workstream F — Reliability and security

- [ ] FORTRESS approval gate for privileged and destructive actions.
- [ ] Encrypted provider credentials and key rotation.
- [ ] MFA for owner and privileged users.
- [ ] Tenant isolation tests.
- [ ] Audit immutability and export.
- [ ] Rate limits, abuse detection and resource quotas.
- [ ] Control-plane backup and tested restore.
- [ ] Provider outage and credential revocation runbooks.
- [ ] Reconciliation detects out-of-band resource changes.
- [ ] Data export and provider migration runbooks.

## Release gates

### Internal alpha
Mock provider only; no customer money and no billable infrastructure actions. API, UI, job state machine and policy tests pass.

### Connected alpha
Provider adapter connected to a verified account. Read-only inventory and cost catalogue validated. No resource creation until cost approval.

### Private beta
Small controlled capacity footprint, explicit per-resource approval, monitoring, backup/restore and support runbooks verified.

### Public launch
Tenant isolation, terms, privacy, acceptable-use, abuse response, billing reconciliation, support, capacity limits and disaster recovery all accepted.

## First implementation priority

Build the control-plane data model, typed job engine, mock provider and owner console before connecting or purchasing any cloud capacity. This creates the product without creating a recurring infrastructure bill.
