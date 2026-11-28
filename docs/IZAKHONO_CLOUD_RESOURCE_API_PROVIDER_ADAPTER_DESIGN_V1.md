# IZAKHONO CLOUD — Resource API & Provider Adapter Technical Design V1

**Status:** Technical design — not implemented, tested, deployed or operational  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Repository:** `bevanshelton-netizen/izakhono-builder`  
**Depends on:** Platform Foundation V1 and HOST Capability Audit V1  
**Scope:** Resource-domain contracts, API boundaries, provider adapter contracts, lifecycle orchestration, policy, audit, metering and staged implementation.

> This document defines a target design. It does not assert that the APIs, schemas, adapters or infrastructure described below currently exist.

## 1. Engineering decision

Build IZAKHONO CLOUD as a distinct infrastructure resource control plane. Reuse the existing IZAKHONO HOST application and native runtime where appropriate, but do not turn HOST's site/domain workflows into the cloud resource authority.

The first implementation must be **read-only inventory plus deterministic dry-run planning**. Billable or destructive provider operations remain disabled until approval, authorization, idempotency, audit, cost controls and isolated tests are implemented and reviewed.

### 1.1 Ownership boundary

IZAKHONO owns the logical resource model, tenant and project records, public API, policy decisions, orchestration, audit, metering, customer experience and support workflows.

An infrastructure supplier may own the physical server, hypervisor, network, storage and data-centre facilities. Supplier resource IDs are references only; they are not IZAKHONO logical IDs. The platform must accurately disclose the execution supplier and region.

### 1.2 Product boundaries

- **IZAKHONO CLOUD** is the authority for infrastructure resources and their lifecycle.
- **IZAKHONO HOST** consumes approved compute, network and storage capacity for managed websites and applications.
- **IZAKHONO BUILDER** builds, validates and releases software artefacts; it is not the cloud resource authority.
- **NODE01** remains a logical software/runtime identity, never a VM, physical host or provider resource.
- **FORTRESS** supplies or governs identity assurance, privileged access, secrets, policy, audit and security telemetry through explicit integration contracts.

## 2. Design principles

1. Provider-neutral customer contracts; provider-specific details stay inside adapters.
2. Tenant isolation is enforced server-side on every request and background job.
3. Desired state and observed state are distinct and reconciled.
4. Every lifecycle mutation is an asynchronous, auditable job.
5. Billable and destructive operations require explicit, scoped approval.
6. Idempotency is mandatory for mutation requests.
7. No provider call occurs before authorization, policy, quota and approval checks pass.
8. No secrets in source control, browser code, API responses, logs or audit payloads.
9. Inventory and planning are read-only by default.
10. A provider outage must not corrupt IZAKHONO logical resource identity or customer history.
11. API evolution is versioned and backward-compatible within a major version.
12. Never represent a requested, queued or simulated action as a completed resource operation.

## 3. Logical architecture and trust boundaries

```text
Customer Portal / HOST / Trusted API Client
                 |
          API Gateway / AuthN
                 |
       Tenant + Project Authorization
                 |
       Resource API (desired state)
                 |
      Policy / Quota / Approval Engine
                 |
        Durable Job Orchestrator
                 |
       Provider Adapter Registry
          /       |       \
      Compute   Network   Storage
          \       |       /
       Provider APIs / Execution Substrate

Cross-cutting:
FORTRESS | Audit | Inventory/Reconciliation | Metering
Price Catalogue | Observability | Backup/Recovery
```

The customer-facing API must never call a provider directly. Provider credentials are held by a server-side secret manager and exposed to adapters only through short-lived, least-privilege access. The adapter boundary is a privileged trust boundary and must be isolated from untrusted tenant input.

The existing HOST application control plane and native runtime are separate layers. Their integration should use a narrow authenticated service API, not shared database writes or implicit trust. The exact implementation location and persistence technology must be decided after a focused code-level design review; this document does not assume that the current D1-style HOST application store is the final cloud resource database.

## 4. Resource domain model

All IDs below are IZAKHONO-generated opaque identifiers (UUIDv7 or another consistently adopted collision-resistant format). Do not expose sequential database IDs.

### 4.1 Core records

| Record | Purpose | Required ownership/scope |
|---|---|---|
| Tenant | Customer organisation or IZAKHONO internal tenant | Global ID; explicit tenant boundary |
| Project | Billing, access and quota boundary inside a tenant | Tenant-scoped |
| Principal | User, service account or operator identity | Issuer and subject recorded |
| RoleBinding | Role assigned to principal on tenant/project/resource | Scope and expiry |
| Region | Published logical service location | Provider and jurisdiction metadata |
| Resource | Common identity, kind, tenant/project, desired and observed state | Tenant/project scoped |
| ProviderBinding | Adapter, provider account, region and external resource ID | Secret-free reference |
| ResourceJob | Requested lifecycle operation and execution history | Tenant/project scoped |
| Approval | Scoped authorization for a costed/destructive action | Actor, scope, expiry and policy version |
| UsageEvent | Immutable measured usage | Tenant/project/resource scoped |
| PriceVersion | Versioned commercial rate and effective period | Currency and catalogue scope |
| AuditEvent | Append-only security and operations evidence | Actor, action, target and outcome |

### 4.2 Common resource envelope

Illustrative TypeScript contract (target shape, not current repository code):

```ts
type ResourceKind =
  | "compute.instance"
  | "compute.image"
  | "network.vpc"
  | "network.subnet"
  | "network.port"
  | "network.public_ip"
  | "network.firewall"
  | "storage.volume"
  | "storage.snapshot"
  | "storage.bucket";

type ResourceState =
  | "requested"
  | "pending"
  | "provisioning"
  | "active"
  | "stopping"
  | "stopped"
  | "updating"
  | "deleting"
  | "deleted"
  | "error"
  | "unknown"
  | "drifted";

interface CloudResource<TSpec = unknown, TStatus = unknown> {
  id: string;                 // IZAKHONO logical ID
  tenantId: string;
  projectId: string;
  kind: ResourceKind;
  name: string;
  regionId: string;
  desiredState: "present" | "absent";
  lifecycleState: ResourceState;
  spec: TSpec;
  status?: TStatus;            // sanitized observed state
  providerBinding?: {
    adapterId: string;
    providerResourceId: string;
    providerRegion?: string;
    lastObservedAt?: string;
  };
  labels?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  version: number;             // optimistic concurrency
}
```

Provider account credentials, access tokens, private keys and raw provider response blobs must never appear in this resource envelope.

### 4.3 Initial resource specifications

The first release should implement only the fields needed for a narrowly scoped compute pilot. The following are future-compatible shapes, not a commitment to launch all resource types at once.

```ts
interface InstanceSpec {
  imageId: string;             // IZAKHONO-approved image ID
  flavorId: string;            // versioned IZAKHONO capacity class
  vcpus: number;
  memoryMiB: number;
  rootDiskGiB: number;
  networkIds: string[];
  sshKeyIds?: string[];
  userDataRef?: string;        // reference to encrypted secret/config object
  billingMode: "hourly" | "monthly";
}

interface NetworkSpec {
  ipv4Cidr?: string;
  ipv6Cidr?: string;
  isolation: "private";
}

interface VolumeSpec {
  sizeGiB: number;
  volumeClass: string;
  encrypted: true;
  attachable: boolean;
}
```

Validation rules:
- Resource and referenced image/flavor/network must belong to the same tenant/project unless an explicit shared catalogue rule permits otherwise.
- Reject overlapping CIDRs within the applicable routing domain.
- Enforce image allow-lists, supported architecture and minimum disk requirements.
- Reject arbitrary provider IDs supplied by customers.
- Enforce quota and price catalogue limits before job creation.
- Treat user-data and SSH public keys as sensitive configuration; never log their content.

## 5. External API design

Base path: `/api/cloud/v1`. All endpoints require authenticated TLS and server-side authorization. JSON examples are illustrative.

### 5.1 Tenant and project context

The authenticated principal is resolved by the identity layer. Tenant and project scope must be derived from authorized memberships, not trusted merely because a caller supplied a tenant ID.

- `GET /tenants` — list accessible tenants.
- `GET /tenants/{tenantId}/projects` — list authorized projects.
- `POST /projects` — create project, subject to tenant role and policy.
- `GET /projects/{projectId}/quotas` — inspect limits and current consumption.

Do not expose cross-tenant search or global provider inventory to tenant principals.

### 5.2 Resource endpoints

- `GET /projects/{projectId}/resources` — list resources with pagination and kind/state filters.
- `POST /projects/{projectId}/instances` — request an instance.
- `GET /resources/{resourceId}` — retrieve a tenant-authorized resource.
- `POST /resources/{resourceId}/actions` — request start, stop, reboot, resize, rebuild or delete.
- `GET /resources/{resourceId}/events` — retrieve authorized lifecycle events.
- `GET /jobs/{jobId}` — inspect job status and sanitized result.
- `POST /projects/{projectId}/plans` — generate a dry-run plan; no provider mutation.
- `GET /catalogue/regions`, `/catalogue/images`, `/catalogue/flavors` — list published options and availability state.

Do not add public endpoints for arbitrary provider commands, raw shell execution, arbitrary image URLs or arbitrary network routes.

### 5.3 Mutation request example

```http
POST /api/cloud/v1/projects/prj_123/instances
Authorization: Bearer <short-lived-token>
Idempotency-Key: 6a2e...unique-client-key
Content-Type: application/json
```

```json
{
  "name": "app-node-01",
  "regionId": "reg_za_1",
  "spec": {
    "imageId": "img_ubuntu_lts_approved",
    "flavorId": "compute.small.v1",
    "vcpus": 2,
    "memoryMiB": 4096,
    "rootDiskGiB": 40,
    "networkIds": ["net_123"],
    "billingMode": "hourly"
  },
  "approvalId": "apr_456"
}
```

The server must validate the request, calculate a price estimate using a pinned price version, verify quota and approval scope, persist the request and job transactionally, and only then make the job eligible for dispatch. A response such as HTTP 202 means **accepted for processing**, not provisioned.

Example response:

```json
{
  "resource": {
    "id": "ins_...",
    "kind": "compute.instance",
    "lifecycleState": "requested"
  },
  "job": {
    "id": "job_...",
    "state": "queued",
    "statusUrl": "/api/cloud/v1/jobs/job_..."
  },
  "estimate": {
    "currency": "ZAR",
    "amount": "0.00",
    "priceVersion": "price_..."
  }
}
```

The zero amount above is a schema placeholder only; a real API must return a calculated estimate or reject the request if price data is unavailable. Never return a fabricated zero price.

### 5.4 Dry-run plan

`POST /projects/{projectId}/plans` accepts a desired resource specification and returns:
- normalized intended changes;
- policy and quota evaluation;
- provider capability match;
- capacity/inventory confidence and observation timestamp;
- itemized estimate and price version, if known;
- approval requirements;
- warnings and blockers;
- explicit `mode: "dry_run"`.

A dry-run must not create, resize, delete, reserve or otherwise mutate provider resources. It must be deterministic for the same inputs, policy, catalogue and inventory snapshot. It must disclose stale or incomplete inventory.

### 5.5 Standard response and error envelope

Use stable machine-readable error codes and a correlation ID:

```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "The requested resource exceeds the project's available quota.",
    "correlationId": "req_...",
    "details": {
      "dimension": "vcpus",
      "limit": 8,
      "requested": 10
    }
  }
}
```

Suggested codes: `AUTHENTICATION_REQUIRED`, `FORBIDDEN`, `TENANT_SCOPE_MISMATCH`, `VALIDATION_FAILED`, `QUOTA_EXCEEDED`, `PRICE_UNAVAILABLE`, `APPROVAL_REQUIRED`, `APPROVAL_EXPIRED`, `IDEMPOTENCY_CONFLICT`, `RESOURCE_NOT_FOUND`, `RESOURCE_STATE_CONFLICT`, `PROVIDER_UNAVAILABLE`, `PROVIDER_CAPABILITY_UNSUPPORTED`, `RECONCILIATION_REQUIRED`.

Never return provider credentials, unfiltered provider error bodies, internal host addresses or secret-bearing stack traces.

## 6. Provider adapter contract

Adapters translate IZAKHONO's stable resource contracts into a supplier's API or an IZAKHONO-operated execution substrate. They must not own customer identity, price policy, approval decisions or IZAKHONO logical IDs.

Illustrative interface:

```ts
interface ProviderCapabilities {
  adapterId: string;
  providerName: string;
  regions: string[];
  resourceKinds: ResourceKind[];
  operations: Record<string, string[]>;
  features: string[];
  observedAt: string;
}

interface ProviderContext {
  requestId: string;
  tenantRef: string;           // opaque adapter reference, not customer PII
  projectRef: string;
  region: string;
  credentialRef: string;       // secret-manager reference only
}

interface ProviderAdapter {
  readonly id: string;

  discoverCapabilities(ctx: ProviderContext):
    Promise<ProviderCapabilities>;

  listResources(ctx: ProviderContext, cursor?: string):
    Promise<{ items: ProviderObservedResource[]; nextCursor?: string }>;

  getResource(ctx: ProviderContext, externalId: string):
    Promise<ProviderObservedResource>;

  estimate?(ctx: ProviderContext, request: ProviderOperation):
    Promise<ProviderCostEstimate>;

  execute(ctx: ProviderContext, operation: ProviderOperation):
    Promise<ProviderOperationResult>;

  healthCheck(ctx: ProviderContext):
    Promise<{ healthy: boolean; checkedAt: string; code?: string }>;
}
```

The first adapter implementation should expose only capability discovery and read-only inventory. The mutation method must remain unavailable or hard-disabled until the approval-gated compute phase is separately authorized and tested. Avoid a generic `execute(command: string)` interface.

### 6.1 Adapter requirements

- Validate every provider response against a runtime schema.
- Normalize provider states to IZAKHONO states while retaining sanitized raw state for diagnostics where safe.
- Support pagination, rate limits, timeouts, bounded retries and cancellation where the supplier supports it.
- Distinguish not-found, permission-denied, throttled, transient and permanent errors.
- Use provider-side idempotency tokens when supported; otherwise use a durable IZAKHONO operation ledger and reconciliation.
- Never log authorization headers, credentials, user data or full unfiltered provider payloads.
- Do not silently fall back to another supplier for a mutation; cross-provider placement requires a new explicit plan and approval.
- Declare capabilities honestly. Unsupported features must be rejected, not simulated as successful.
- Record adapter version and provider API version for each operation.
- Make supplier-specific IDs private to the adapter binding and operator diagnostics.

### 6.2 Adapter registry

An adapter registry maps an approved logical region and resource capability to a configured adapter. Registry entries are operator-controlled, versioned and audited. Tenant input cannot select arbitrary adapter code, account credentials or provider endpoints.

A provider account is not eligible for production use until account ownership/authority, billing owner, jurisdiction, region, support, limits, IP policy, data processing terms and budget are reviewed.

## 7. Lifecycle and job orchestration

### 7.1 Job state machine

```text
created -> policy_check -> awaiting_approval -> queued
   |             |                |              |
   |             v                v              v
   |           rejected         expired        running
   |                                             |
   |                       +---------------------+----------------+
   |                       |                     |                |
   |                    succeeded             retry_wait        failed
   |                                             |
   +---------------------------------------------+
```

Cancellation is a requested state, not proof that the provider operation stopped. A job may become `cancelled` only after the orchestrator confirms no mutation occurred or a compensating action completed. If provider outcome is uncertain, mark the job `reconciliation_required` and block conflicting operations.

### 7.2 Job record

```ts
interface ResourceJob {
  id: string;
  tenantId: string;
  projectId: string;
  resourceId?: string;
  operation: string;
  state: string;
  idempotencyKey: string;
  requestHash: string;
  policyVersion: string;
  approvalId?: string;
  priceVersion?: string;
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  lastErrorCode?: string;
  correlationId: string;
}
```

Persist the job and idempotency record before dispatch. Enforce a unique constraint on the idempotency scope (principal/tenant/project + key). Reusing a key with a different normalized request hash returns `IDEMPOTENCY_CONFLICT`; replaying the same request returns the original job/resource response.

### 7.3 Execution rules

1. Authenticate and authorize the caller.
2. Resolve tenant/project membership and resource scope.
3. Validate schema, references and current resource state.
4. Evaluate quotas, policy, price and required approval.
5. Persist request, audit event, idempotency record and queued job atomically.
6. Worker rechecks approval validity, policy version and resource version before dispatch.
7. Adapter performs one bounded operation with correlation and idempotency context.
8. Persist sanitized result and observed provider binding.
9. Reconcile actual provider state before marking success.
10. Emit metering only from verified usage evidence.

Retries are permitted only for classified transient errors and idempotent operations. Never blindly retry create, charge, allocate-IP or delete after an ambiguous timeout. Reconcile first.

## 8. Policy, approvals and cost controls

### 8.1 Mandatory policy gates

Every mutation must pass:
- authenticated principal and active session;
- role and project scope;
- resource ownership;
- service and region allow-list;
- quota and capacity check;
- price availability and maximum-spend check;
- approval requirement;
- operation-specific safety rules;
- rate and concurrency limits.

### 8.2 Approval object

Approval is bound to:
- exact tenant and project;
- operation and resource specification hash;
- provider/region or allowed provider set;
- maximum amount and currency;
- price version and estimate expiry;
- approver identity and authority;
- expiry time and one-time use state.

Changing the resource specification, supplier, region, price version or maximum amount invalidates the approval. A general “approved” flag is not sufficient.

For internal IZAKHONO infrastructure, require an authorized owner/operator approval before any action that creates recurring cost, exposes a public endpoint, changes security posture or destroys data. For customer resources, require explicit customer authorization under the approved contract and spending controls.

### 8.3 Price catalogue

Price entries must be versioned and effective-dated. Include currency, billing unit, included limits, tax treatment, supplier cost basis, customer price, rounding rules and overage policy. Store estimates and actual usage separately.

Do not hardcode commercial plan prices into route handlers. Do not infer cleared payment from invoice creation. Payment status must come from a reconciled payment record or trusted payment provider event. Billing automation is out of scope until finance controls are approved.

## 9. Inventory and reconciliation

The initial inventory pipeline is read-only:

1. Adapter enumerates resources using least-privilege credentials.
2. Responses are validated and normalized.
3. Each external resource is matched to a known ProviderBinding.
4. Unmatched resources are reported as unmanaged observations, never silently imported as customer-owned.
5. Missing known resources are marked `unknown` or `drifted` pending confirmation; do not auto-delete logical records.
6. Differences between desired and observed state generate drift events.
7. Every observation includes source, adapter version and timestamp.

Inventory freshness must be visible. Stale inventory cannot be treated as guaranteed capacity or a live price quote. Reconciliation must be safe to repeat and must not mutate infrastructure in V1.

## 10. Metering and audit

### 10.1 Usage event

Usage events are append-only and attributable to a resource, tenant, project, meter and time window. Each event includes:
- unique event ID and deduplication key;
- meter name and unit;
- quantity and start/end timestamps;
- evidence source and observation timestamp;
- resource and tenant/project IDs;
- adapter and measurement version;
- correction/supersession reference if later corrected.

Do not derive billable usage solely from requested configuration or an unverified provider response. For early pilots, reconcile provider usage manually before customer invoices.

### 10.2 Audit event

Record actor, actor type, tenant/project, action, target, timestamp, outcome, reason, policy version, approval reference, correlation ID and sanitized before/after summaries. Audit must be append-only to application roles and protected against ordinary operator alteration. Secrets and personal data should be excluded or minimized.

## 11. Security and privacy controls

Minimum controls before any mutating pilot:
- MFA for privileged operators and strong service identity;
- least-privilege provider credentials stored in a secret manager;
- short-lived tokens and rotation/revocation process;
- tenant-scoped authorization in API and workers;
- default-deny ingress and explicit egress policy;
- validated and signed/verified image catalogue;
- encryption in transit and at rest where supported;
- secure handling of user-data and SSH keys;
- rate limiting, abuse controls and resource caps;
- immutable audit export and alerting for privileged actions;
- vulnerability and dependency management;
- data retention, deletion and incident response procedures;
- backup and restore of control-plane state, tested independently.

FORTRESS integration should use documented service contracts for identity assertions, authorization decisions, secret references, audit events and security alerts. Do not couple the cloud domain model directly to undocumented FORTRESS internals.

## 12. HOST integration contract

HOST must request capacity through the cloud resource API or a narrowly scoped internal service client. It must not write cloud provider bindings or invoke supplier APIs itself.

Initial HOST integration should be read-only or dry-run:
- map HOST site/service plan to a published cloud capacity class;
- validate tenant/project mapping;
- request a dry-run plan and display capacity, policy and cost blockers;
- require the applicable approval before any resource request;
- record the cloud resource ID against the HOST workload;
- reconcile workload health separately from VM lifecycle health.

Existing HOST customer, domain, site, subscription, invoice and mailbox workflows remain HOST concerns. Cloud resource usage and supplier bindings remain CLOUD concerns. The systems exchange stable IDs and signed service-to-service requests, not shared mutable tables.

## 13. Observability and operational readiness

Every API request and job carries a correlation ID. Collect:
- API latency, error rate and authorization denials;
- job queue depth, age, retries and stuck jobs;
- adapter availability, rate-limit and provider error rates;
- inventory freshness and reconciliation drift;
- resource state transition duration;
- quota and capacity exhaustion;
- metering lag and billing reconciliation variance.

Do not log secrets or full customer user-data. Alert on repeated authorization failures, approval bypass attempts, unexpected public IP creation, cost threshold breaches, provider credential errors and unresolved destructive operations.

Define runbooks for provider outage, credential revocation, stuck jobs, partial create/delete, tenant isolation incident, lost control-plane state and restore. A service status must distinguish control-plane health from supplier/compute-plane health.

## 14. Proposed implementation layout

The following is a proposed modular layout, not a statement about current repository folders. Final placement should be aligned with the repository's actual TypeScript conventions during implementation.

```text
products/izakhono-cloud/
  README.md
  src/
    api/
      routes/
      schemas/
      errors/
    domain/
      resources/
      tenants/
      projects/
      jobs/
      approvals/
      pricing/
      metering/
      audit/
    policy/
    orchestration/
    adapters/
      contracts/
      registry/
      inventory/
    persistence/
    security/
    observability/
  tests/
    unit/
    contract/
    integration/
  docs/
```

Keep provider adapters independently testable. Avoid introducing a framework or database dependency until the existing repository stack, deployment model and ownership boundary have been reviewed.

## 15. Test strategy and acceptance gates

### Gate A — domain and contract tests
- schema validation and invalid references;
- tenant/project isolation;
- resource state transition legality;
- API compatibility and stable error codes;
- provider response normalization;
- adapter capability declarations;
- idempotency and request-hash conflicts.

### Gate B — policy and orchestration tests
- missing, expired, wrong-scope and reused approvals;
- quota exhaustion and price unavailable;
- worker recheck after approval or policy change;
- duplicate delivery and concurrent mutation;
- transient vs permanent provider errors;
- timeout with ambiguous provider outcome;
- cancellation and reconciliation behavior.

### Gate C — read-only inventory
- pagination and rate limits;
- malformed provider response;
- unknown external resources;
- missing resources and drift;
- stale inventory indication;
- proof that inventory/dry-run paths make no provider mutations.

### Gate D — isolated provider sandbox
Only after explicit approval of the account, provider, region, budget and test resources:
- create/start/stop/reboot/delete lifecycle;
- duplicate requests and timeout recovery;
- network isolation and firewall defaults;
- actual cost reconciliation;
- cleanup and evidence that no billable resources remain.

### Gate E — pilot readiness
- security review and tenant isolation evidence;
- independent backup/restore;
- support and incident runbooks;
- legal/privacy and supplier terms review;
- service catalogue and accurate customer disclosures;
- operational monitoring and rollback plan.

No gate is passed merely because source code exists. Record exact test command, environment, commit, result and reviewer.

## 16. Delivery sequence

| Step | Deliverable | Mutating? | Exit condition |
|---|---|---:|---|
| 1 | Code-level placement and persistence review | No | Confirm actual repository conventions and boundary |
| 2 | Resource schemas and state machine | No infrastructure | Unit tests pass |
| 3 | Adapter contracts and capability registry | No infrastructure | Contract tests pass |
| 4 | Read-only inventory adapter | Read-only provider access only | Inventory evidence and no-mutation test |
| 5 | Deterministic dry-run planner | No | Repeatable plan and cost/policy blockers |
| 6 | Approval, job and idempotency services | No provider mutation | Security and concurrency tests pass |
| 7 | One approved compute adapter | Yes, sandbox only | Explicitly approved test account and budget |
| 8 | Network/storage and HOST integration | Yes, sandbox then pilot | Isolation, recovery and reconciliation gates |
| 9 | Limited customer pilot | Customer-facing | Operational, legal and commercial acceptance |

## 17. Explicit exclusions for this design stage

- No provider account connection or credential collection.
- No cloud server, VM, volume, public IP, snapshot or bandwidth purchase.
- No production API implementation or database migration.
- No deployment, host bootstrap, Docker execution or activation script.
- No changes to the existing HOST runtime.
- No customer billing or payment processing.
- No claim that a region, service or adapter is live.
- No assumption that Hetzner or another supplier is selected.

## 18. Decisions required before implementation

The next engineering pass should confirm from the repository:
1. Existing TypeScript runtime and module conventions.
2. Current HOST API authentication and authorization model.
3. Current persistence interfaces and migration practices.
4. Job queue and retry facilities already available.
5. Test runner and CI commands.
6. Existing audit and secret-management integrations.
7. Whether a separate cloud service/package can be deployed without coupling to HOST.

These are code-review decisions, not blockers to this domain design. Avoid duplicating an existing abstraction until those files are inspected.

## 19. Definition of V1 success

The first IZAKHONO CLOUD software milestone is successful when an authorized operator can inspect approved provider inventory through a read-only adapter, map it to IZAKHONO logical resource records, generate a deterministic dry-run plan, and produce a complete audit trail—without any provider mutation or unexpected cost.

Only after this is demonstrated should approval-gated compute lifecycle implementation begin.

**Engineering principle: IZAKHONO controls the resource contract and customer experience; providers supply replaceable execution capacity.**
