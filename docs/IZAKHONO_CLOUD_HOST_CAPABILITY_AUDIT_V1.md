# IZAKHONO CLOUD — Existing HOST Capability Audit V1

**Review type:** Read-only source inspection  
**Repository:** bevanshelton-netizen/izakhono-builder  
**Baseline:** main branch at time of inspection  
**Status:** Findings documented; no code, infrastructure or data changed  
**Important:** Source presence is not proof of successful tests, deployment, public reachability or production acceptance.

## 1. Executive finding

IZAKHONO already has a meaningful owned-first hosting foundation. The strongest reusable component is the native HOST runtime and its deployment/acceptance workflow. However, the current implementation is a managed website-hosting control plane, not yet a general-purpose cloud control plane comparable to Hetzner.

The next step is to extend the existing HOST architecture into a provider-neutral resource control plane. Do not rebuild the website runtime, and do not represent the existing code as a live cloud.

## 2. Evidence inspected

Read-only inspection covered:
- `products/izakhono-host/README.md`
- `products/izakhono-host/OWNED-RUNTIME-V1.md`
- `products/izakhono-host/CLUSTER-NODE-ROLES.md`
- `products/izakhono-host/src/index.ts`
- `products/izakhono-host/src/providers.ts`
- `products/izakhono-host/package.json`
- `products/izakhono-host/docker-compose.owned.yml`
- `products/izakhono-host/NODE-PREFLIGHT.sh`
- `products/izakhono-host/NODE01-ACTIVATE.sh`
- `products/izakhono-host/NODE-COMPLIANCE.sh`
- `products/izakhono-host/bootstrap-owned.sh`
- `products/izakhono-host/backup-owned.sh`
- `products/izakhono-host/restore-owned.sh`
- `products/izakhono-host/runtime/control-plane/smoke.mjs`
- repository root `package.json`

This review did not inspect every repository file, run CI, connect to a database, contact a cloud provider or execute any host script.

## 3. Capability matrix

| Capability | Source evidence | Assessment |
|---|---|---|
| Native website runtime | Hostname-based static site serving, persistent document roots, health endpoint and TLS admission described in HOST README and smoke test | Implemented in source; CI/runtime execution not independently rerun |
| Site provisioning | Native runtime provision endpoint and smoke test | Implemented for site-level workflow; not VM/compute provisioning |
| Customer/domain/site control plane | HOST API with customer, domain, site, job, subscription and invoice operations | Implemented in source; tied to current HOST schema and environment |
| DNS provider adapter | Cloudflare zone and record API implementation | Integrated adapter exists; not provider-neutral yet |
| Owned DNS | CoreDNS service definition and zone baseline | Configured in source; public delegation and independent secondary not verified |
| Edge/TLS | Caddy configuration and on-demand TLS admission flow | Configured in source; public TLS and external DNS not verified |
| Data services | PostgreSQL, MinIO and Valkey service definitions | Compose baseline exists; deployed state and recovery not verified |
| Mail services | Contact gateway and mail bridge service definitions | Initial service architecture exists; deliverability, anti-abuse and production mail acceptance not verified |
| Host suitability preflight | Read-only preflight script | Implemented in source; requires a real, identified Linux execution host |
| Runtime activation | Bootstrap and activation scripts | Implemented in source; starts containers and creates local secrets; not run |
| Compliance checks | Read-only node compliance script | Implemented in source; no execution evidence collected |
| Backup | Runtime data archive and SHA-256 checksum script | Implemented in source; backup scope and off-host/independent restore not demonstrated |
| Restore | Explicit-confirmation restore script | Implemented in source; destructive restore path not exercised |
| Cloud VM lifecycle | No evidence found in inspected HOST files | Missing from inspected scope |
| Virtual networking/IPAM/firewall | No cloud resource APIs found in inspected HOST files | Missing from inspected scope |
| Tenant compute quotas and placement | No evidence found in inspected HOST files | Missing from inspected scope |
| Resource metering and cloud billing | HOST invoice/subscription records exist; no compute/storage/network usage metering found | Partial for HOST commerce; missing for cloud resource billing |
| Provider-neutral compute/storage adapters | Not found in inspected files | Missing from inspected scope |
| Multi-region/failure-domain control | Logical role architecture documented | Architecture only; actual multi-host deployment not evidenced |

## 4. Important implementation observations

### 4.1 Two distinct control-plane layers

The repository contains a HOST application control plane using D1-style database and asset bindings, plus a native owned runtime deployed through Docker Compose. These should remain distinct, with a clear API contract and trust boundary between customer/business workflows and the owned execution substrate.

The HOST provider adapter currently includes Cloudflare DNS operations and a native-runtime site provision call. It does not provide general compute, volume, network or image lifecycle.

### 4.2 Provider coupling

The DNS workflow is explicitly Cloudflare-specific. Preserve it as one adapter, but place it behind a provider-neutral DNS contract before adding other providers or an IZAKHONO-operated authoritative DNS control plane.

### 4.3 Customer onboarding and commercial controls

The inspected onboarding route creates customer, domain, site, subscription, invoice and mailbox records and queues provisioning jobs. The code contains fixed example plan/amount values. These must be moved to versioned catalogue/price records before customer-facing commercial use. Payment clearance and provisioning authorization must be explicit, idempotent and reconciled; creating an invoice record is not proof of payment.

### 4.4 Runtime stack and isolation

The Compose baseline defines the native runtime, contact gateway, mail bridge, Caddy, CoreDNS, PostgreSQL, MinIO and Valkey. It provides a useful single-host bootstrap foundation. It does not itself prove tenant isolation, high availability, independent data failure domains, public DNS delegation, production mail delivery or disaster recovery.

The current Compose definition also uses upstream image tags, including mutable tags. Production image pinning, provenance, vulnerability scanning and controlled upgrades are required.

### 4.5 Backup and restore

The backup script archives the native host-runtime `/data` volume. The inspected script does not demonstrate consistent PostgreSQL backup, MinIO object backup, Valkey persistence recovery, Caddy state recovery, encryption, off-host retention or a tested independent restore. The restore script replaces runtime data after explicit confirmation. Expand the backup plan to cover every stateful service and prove recovery onto a separate execution host.

### 4.6 Activation safety

The preflight is read-only and explicitly requires an identified, authorized host. The activation/bootstrap scripts are not read-only: they generate local secrets, build images and start services. Do not execute them until an execution host, owner authority, cost, network exposure and change plan are approved.

## 5. Recommended target architecture

Extend the existing codebase with an IZAKHONO CLOUD resource control plane:

1. **Tenant and project service** — tenant-scoped identities, roles, projects, quotas and audit.
2. **Resource API** — stable customer-facing contracts for instances, images, networks, ports, addresses, volumes and snapshots.
3. **Policy and approval engine** — authorization, quota, risk, estimated price and owner/customer approval before billable or destructive actions.
4. **Job orchestrator** — asynchronous, idempotent resource lifecycle with retry policy, cancellation and event history.
5. **Provider adapter contracts** — separate adapters for compute, network, storage, DNS and edge. Provider-specific identifiers remain external references.
6. **Inventory and reconciliation** — discover external resource state read-only first; compare desired and observed state.
7. **Metering and price catalogue** — immutable usage events, versioned prices, transparent estimates and reconciled invoices.
8. **FORTRESS integration** — privileged identity, secret access, audit, policy enforcement and security telemetry.
9. **HOST integration** — HOST consumes approved compute/network/storage capacity without becoming the cloud resource authority.

## 6. Required first implementation sequence

### Phase 1 — contracts and read-only inventory
- Define typed resource schemas and lifecycle state machines.
- Define provider adapter interfaces for inventory, pricing and capability discovery.
- Implement a read-only inventory adapter and deterministic dry-run plan.
- Record resource owner, supplier, region, immutable external ID, capacity, state and observation time.
- Add tests for tenant scoping, authorization and provider response validation.

### Phase 2 — approval-gated compute MVP
- Add a compute provider adapter behind a strict interface.
- Implement create/start/stop/reboot/resize/delete as queued jobs.
- Require explicit cost estimate and approval token for every billable operation.
- Enforce quotas, idempotency, concurrency locks and audit events.
- Begin in an isolated test account and test resources only after explicit owner approval.

### Phase 3 — network and storage
- Add private networks, firewall rules, public IP lifecycle, volumes and snapshots.
- Enforce default-deny networking and tenant isolation.
- Add encrypted backup and restore to a separate host.
- Test failure, retry, partial completion and reconciliation.

### Phase 4 — limited private pilot
- Integrate HOST with the cloud resource contract.
- Publish only verified service classes and actual capacity.
- Reconcile resource usage and invoices before automating customer billing.
- Add support, incident, maintenance and service-status procedures.

## 7. Acceptance criteria for the first cloud MVP

The first private MVP is acceptable only when:
- tenant isolation and authorization tests pass;
- resource state is reconciled against actual provider inventory;
- duplicate requests cannot create duplicate billable resources;
- no billable action can execute without explicit approval;
- estimated and actual costs are recorded and reconciled;
- secrets never enter logs, source control or browser code;
- provider failure and partial job completion are handled safely;
- firewall and network defaults are secure;
- backups can be restored to an independent execution host;
- operator audit evidence is complete;
- tests and staging acceptance evidence are recorded.

## 8. Current blockers

1. No verified Linux execution host is currently enrolled or available in this workflow.
2. SentinelX currently reports no connected hosts.
3. The previous Hetzner integration attempt has not been verified; no cloud integration is present in the latest SentinelX integration listing.
4. No approved compute capacity, provider account, region, budget or recurring cost has been established.
5. No actual public DNS/TLS, mail deliverability, backup/restore or production acceptance evidence was collected in this audit.

These blockers do not prevent software-level contract design or local isolated tests, but they block infrastructure activation and any claim of live cloud service.

## 9. Actions deliberately not taken

- No code implementation changes.
- No test suite or CI run.
- No Docker commands or host scripts executed.
- No credentials or secrets accessed.
- No provider account connected.
- No server, volume, IP, snapshot or other paid resource created.
- No database migration or production deployment.

## 10. Decision

**Reuse IZAKHONO HOST as the managed application-hosting layer. Build IZAKHONO CLOUD as a separate, provider-neutral infrastructure resource control plane.** Start with read-only inventory and dry-run planning. Only then implement approval-gated compute lifecycle.

The first cloud MVP should be a small, secure and auditable infrastructure platform—not an attempt to recreate every Hetzner product at once.
