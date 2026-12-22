# SENTINEL architecture and staged capability plan

## Control plane

1. Inventory: owner-approved software services and logical node identities.
2. Scheduler: bounded, continuous, recoverable observation cycles.
3. Probe workers: HTTP status, DNS resolution, TLS certificate metadata and latency.
4. Correlation: health classification, state-change detection and incident journal.
5. Policy engine: typed action proposals with default-deny boundaries.
6. Evidence: timestamped, hash-linked event records.
7. Console/API: authenticated read-only operator visibility.

## Logical nodes versus execution hosts

NODE01–NODE04 are IZAKHONO software-defined logical infrastructure identities. They are not synonymous with physical computers or cloud virtual machines. SENTINEL may monitor an approved software endpoint representing a logical node. A separate execution-host inventory is required before host-level telemetry is claimed.

## Worker handoff contract

Every future worker task must carry:
- stable task and project IDs;
- worker role and capability requirements;
- input artifact references and immutable version;
- explicit dependencies and predecessor completion evidence;
- idempotency key, deadline and retry budget;
- output artifact references, test results and structured handoff note;
- security classification and required approvals.

A task is complete only after its output contract and tests pass. Failed tasks return to the responsible worker with bounded retry and escalation; downstream workers must not consume unverified outputs.

## Security model

- Default deny for unknown targets and action types.
- Read-only probes in this release.
- Bearer-token authentication for operator APIs; token must be injected through protected runtime configuration.
- No arbitrary shell, command execution, remote file access or destructive remediation.
- No public bind by default; use an authenticated private edge.
- Separate approval and rollback evidence for reversible production changes.
- Audit every policy decision and operational state transition.

## Capability stages

- **Stage 1 — Foundation:** local probes, console, API, evidence journal and CI.
- **Stage 2 — Integrations:** Builder, FORTRESS and logical-node health adapters. SENTINEL can now receive GUARDIAN evidence and mirror local journal events through an explicitly injected FORTRESS audit store; production attachment still requires the owning runtime to supply its authorized store and tenant/job identity.
- **Stage 3 — Security intelligence:** event correlation, baselines, anomaly scoring and threat-feed ingestion with provenance.
- **Stage 4 — Controlled response:** typed, idempotent, reversible actions with explicit approvals and post-action verification.
- **Stage 5 — Fleet operations:** approved host telemetry, software inventory, configuration drift and recovery workflows.

No stage is considered production complete without passing automated tests and live verification in the owned runtime.
