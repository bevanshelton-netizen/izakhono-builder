# IZAKHONO Resilience Operations — Software-First Architecture

**Status:** Architecture baseline for implementation  
**Scope:** IZAKHONO ONE, BUILDER, FORTRESS, AGENT COMMAND and independently deployable portfolio services  
**Principle:** Software-first, provider-neutral, owned-first and externally reversible.

## 1. Purpose

IZAKHONO Resilience Operations (IRO) makes recovery a continuous property of the software lifecycle. A process being online is not proof that it is trustworthy. Recovery is complete only after the restored data, code, configuration, identities, permissions, dependencies and application behaviour have been validated.

This architecture is software-first. It does not require a named physical machine, laptop, fixed cloud provider or permanent infrastructure vendor. Execution substrates are replaceable adapters. NODE01 remains a logical software identity, never a machine.

This document defines the target design. It does not claim that backups, off-site copies, restore drills or production recovery have already been executed.

## 2. Service boundaries

IRO is a portfolio control-plane capability with independently deployable components:

| Component | Responsibility |
| --- | --- |
| Asset Registry | Inventory services, datasets, agents, models, integrations, dependencies and owners. |
| Policy Engine | Assign criticality, recovery objectives, retention, approval and data-classification rules. |
| Snapshot Coordinator | Request consistent application, database, configuration and model-state snapshots through adapters. |
| Backup Catalog | Store manifests, versions, checksums, provenance and lifecycle state. |
| Storage Adapters | Write encrypted recovery objects to configured owned or authorised external storage. |
| Integrity Verifier | Verify object hashes, signatures, completeness, schema compatibility and provenance. |
| Restore Orchestrator | Restore into an isolated namespace using pinned release and dependency versions. |
| Validation Runner | Run database, application, security, agent-policy and workflow acceptance tests. |
| Evidence Ledger | Record immutable or tamper-evident events, approvals, test results and operator identity. |
| Recovery Console | Show readiness, RPO/RTO, backup freshness, drill results and unresolved gaps. |

Components communicate through versioned contracts. A product can use IRO through an authenticated API or export/import contract without depending on another product's private runtime.

## 3. Recovery lifecycle

1. **Discover:** maintain an inventory of assets and dependency relationships.
2. **Classify:** assign business criticality, data sensitivity, RPO, RTO and recovery owner.
3. **Capture:** create application-consistent snapshots and signed manifests.
4. **Replicate:** copy encrypted snapshots to an independent failure domain.
5. **Verify:** check signatures, checksums, completeness, schema and provenance.
6. **Rehearse:** restore into an isolated environment with no production credentials or routes.
7. **Validate:** test data consistency, service health, security policy and business-critical workflows.
8. **Approve:** require a separate authorised human approver for production reinstatement after a security incident or material data-integrity event.
9. **Prove:** record the recovery point, release, checks, exceptions, approver and measured recovery time.

A green infrastructure health check is not a recovery acceptance result.

## 4. Software-first execution model

IRO MUST NOT depend on a particular physical or virtual host identity.

- **Logical identity:** NODE01 is software identity and policy scope.
- **Execution substrate:** a replaceable runner, container, managed runtime or other authorised compute environment.
- **State:** durable manifests and recovery metadata are stored separately from ephemeral workers.
- **Storage:** adapters implement a common object-store contract; at least one recovery copy must be outside the primary failure domain.
- **Secrets:** credentials are retrieved at runtime from an authorised secret manager; secrets are never stored in source, manifests or ordinary backups.
- **Network:** recovery environments default to isolated networking and deny production ingress/egress unless an approved test requires it.
- **Portability:** exports include checksummed data, schema/version metadata and documented restore instructions.

A software NODE can be instantiated and tested in an eligible execution environment. Production service availability, public DNS/TLS and disaster-recovery readiness remain separate claims requiring independent evidence.

## 5. Recovery manifest contract

Each recovery point MUST have a machine-readable manifest containing:

- manifest schema and version;
- stable asset and logical NODE identifiers;
- application release and source revision;
- capture timestamp in UTC;
- data and configuration object identifiers;
- dependency and schema versions;
- encryption key reference (never the key itself);
- per-object size, cryptographic hash and media type;
- signature and signer identity;
- consistency method and capture result;
- data classification and retention policy;
- validation status and validation-suite version;
- replication destinations and replication verification status.

Manifests are append-only once signed. Corrections create a new manifest version and preserve the prior audit record.

## 6. AI-specific recovery requirements

AI recovery covers more than model files. It includes:

- agent identity, owner, role and capability declarations;
- approved system instructions and policy versions;
- memory snapshots with provenance and integrity metadata;
- model provider, model identifier, version and configuration;
- retrieval indexes, source documents and data lineage;
- tool and integration bindings, excluding reusable secret values;
- evaluation datasets and known-good behaviour tests;
- delegation, approval and permission policies.

After restoration, agent authority MUST be re-evaluated against current policy. Historical permissions are not automatically reinstated. A restored agent cannot approve its own recovery, elevate its own privileges or silently resume external actions.

Suspected poisoned or corrupted data is quarantined. A successful checksum alone does not prove that content is semantically clean.

## 7. Security and isolation controls

- Encrypt recovery objects in transit and at rest.
- Separate production, backup and recovery identities.
- Use least-privilege, short-lived credentials where supported.
- Protect critical recovery copies against ordinary production deletion or modification.
- Verify provenance and signatures before restore.
- Scan restored software and dependencies before execution.
- Never restore production secrets into a test environment.
- Do not automatically execute restored agent instructions or queued external actions.
- Log every snapshot, replication, verification, restore, test, approval and failure.
- Rate-limit and single-flight destructive recovery operations.
- Preserve a known-good release for rollback.

## 8. RPO, RTO and service tiers

RPO and RTO are assigned per service after business-impact assessment. They MUST NOT be invented as portfolio-wide guarantees.

Each service records:
- approved RPO and RTO;
- last successful snapshot;
- last verified independent copy;
- last successful isolated restore;
- measured restore duration and data-loss window;
- unresolved exceptions and accountable owner.

If a target has not been tested, it is marked **unproven**, not compliant.

## 9. Integration gates

### BUILDER release gate

A production release candidate must include:
- source revision and reproducible build metadata;
- dependency and security scan results;
- application test results;
- a recoverable release artefact or rollback reference;
- a current verified recovery point for stateful services;
- an approval record where policy requires one.

The gate blocks promotion when required evidence is absent, stale, invalid or incomplete. CI success alone is not proof of deployment or recovery.

### FORTRESS integration

FORTRESS consumes security findings and incident signals, coordinates containment, records evidence and marks recovery points as trusted, suspect or quarantined. A threat signal may block restoration even when storage integrity checks pass.

### AGENT COMMAND integration

Agent suspension, credential revocation, memory recovery, policy revalidation and controlled reactivation are separate auditable actions. Fleet-wide emergency stop must remain available independently of ordinary agent execution.

### IZAKHONO ONE integration

The ONE control plane exposes service readiness and recovery evidence while preserving each product's independent deployment boundary. It must not expose secrets or permit one product to access another product's private state without explicit authorisation.

## 10. Minimum acceptance tests

IRO is not production-ready until automated tests demonstrate:

1. manifest schema validation and signature verification;
2. checksum failure detection after object alteration;
3. missing-object and incomplete-snapshot detection;
4. encrypted storage adapter round-trip;
5. replication to a separate configured failure domain;
6. restore into an isolated namespace without production credentials;
7. database consistency and schema compatibility checks;
8. application health and critical workflow tests after restore;
9. agent permission revalidation and prevention of self-approval;
10. evidence-ledger completeness and tamper detection;
11. rollback to a previously verified release;
12. failure-safe behaviour when storage, keys, dependencies or validators are unavailable.

Tests must use synthetic or approved non-production data. Destructive tests must never target production state.

## 11. Phased implementation

### Phase A — software contracts
Define schemas, API contracts, policy model, asset registry and evidence events. No infrastructure provisioning is required.

### Phase B — local deterministic reference implementation
Implement manifest creation, checksums, signature verification, test fixtures and a filesystem adapter for synthetic data. This is a test adapter, not a production backup target.

### Phase C — portable storage and secrets adapters
Add authorised object-storage and secret-manager adapters. Require explicit configuration and verify encryption and access boundaries.

### Phase D — isolated restore runner
Implement ephemeral restore environments, network isolation, validation suites and cleanup.

### Phase E — portfolio integration
Connect BUILDER release gates, FORTRESS incident states, AGENT COMMAND recovery controls and ONE reporting APIs.

### Phase F — operational certification
Run independent recovery drills, measure RPO/RTO, review security evidence and publish only verified readiness claims.

## 12. Non-goals and approval boundaries

IRO does not silently provision paid infrastructure, change DNS, publish services, delete retention data, rotate production credentials, restore production databases or reactivate agents.

Routine non-destructive engineering and synthetic tests can run autonomously. Financial commitments, destructive actions, production data restoration, public release and security-sensitive privilege changes require the relevant explicit approval.

## 13. Definition of done

The architecture is implemented only when code, tests, operational evidence and recovery exercises support the claims. A document, CI workflow, backup configuration or successful artifact upload alone does not prove an operational recovery service.
