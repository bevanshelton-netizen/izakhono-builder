# IZAKHONO SENTINEL — Sovereign architecture and build plan

## Purpose

Replace SentinelX with an IZAKHONO-owned control plane and agent fabric. SentinelX may be used only as a temporary reference or migration aid; it is not a required authority or production dependency.

## Components

- **SENTINEL Core:** inventory, scheduler, probe engine, incidents and evidence journal.
- **SENTINEL Runtime Agent:** outbound-only, bounded telemetry reporter for approved execution substrates.
- **SENTINEL Enrollment:** per-agent identity issuance, signed reports, replay protection, revocation and re-enrollment rotation.
- **IZAKHONO DATA adapter:** tenant-scoped PostgreSQL event journal and logical-node state persistence through an injected authorized connection; no self-provisioned DB access.
- **Owner-runtime bootstrap:** explicit pre-start injection of the database connection, tenant identity and durable private state directory; production temporary paths and symlink state roots are rejected.
- **Owned-runtime bridge:** read-only integration with existing IZAKHONO ONE node and service registries through the owner-authorized `iz_one_node_control` RPC.
- **Alert delivery bridge:** minimised in-app incident notifications with deterministic idempotency keys through an injected IZAKHONO ONE notifier; external channels remain disabled.
- **SENTINEL Policy Engine:** typed action policy, approval checks, idempotency and rollback gates.
- **SENTINEL Console:** authenticated operator experience.
- **FORTRESS:** identity boundary, policy decisions, audit and security events.
- **GUARDIAN:** independent logical-node health evidence.
- **PROVISIONER:** approved provisioning and recovery jobs.
- **NODE01–NODE04:** logical software infrastructure identities, not hardware assets.

## Trust boundaries

1. Default deny for inbound administrative access.
2. Agents initiate outbound TLS connections only.
3. No arbitrary URL, shell, command or file path may be supplied by an API caller.
4. Logical node identity is distinct from runtime binding.
5. Runtime binding is verified separately and may change without changing logical identity.
6. Agent reports are data, not instructions; never execute content from telemetry.
7. Every policy decision and state transition is auditable. The local hash-chained evidence journal can be independently verified end-to-end; a protected operator API reports integrity status and the first failing record index without exposing event payloads. Journal writes are serialized, and new evidence is refused if prior records fail verification, preventing the system from silently extending a tampered chain.
8. Secrets are injected from IZAKHONO VAULT or an approved secret channel, never stored in source or telemetry.
9. Customer workloads and tenant data remain scoped and isolated.
10. No agent is promoted to trusted status from a heartbeat alone.
11. Owner-runtime reads use an already-authorized injected RPC callable; SENTINEL does not create credentials or make an unapproved connection.
12. Registry evidence is minimized before it enters SENTINEL; workload definitions, private metadata and job payloads are excluded.

## Owner-runtime bridge

`owned_runtime.py` reads the existing IZAKHONO ONE node registry and service overview through `iz_one_node_control`. It does not create or execute node jobs. Node health is true only when the logical identity is allowlisted, the registry state is ready, health and security posture are healthy/ready, and the last observation is within the freshness window. The adapter produces a minimal GUARDIAN decision payload. A future job/action integration must separately implement typed operations, independent approval, idempotency, expiry, post-action verification and FORTRESS audit evidence; the presence of the existing node-job RPC is not permission to invoke it.

## Agent enrollment hardening gate

The runtime agent now uses per-node random credentials issued through the admin-authenticated enrollment endpoint. The server stores only SHA-256 token hashes. Every report is signed over the exact body, timestamp and nonce with HMAC-SHA256; the server enforces a five-minute timestamp window and persists nonces to prevent replay across restarts. Re-enrollment rotates a node credential; revocation is supported by the security store. Remaining production gates: VAULT-backed delivery and key protection, tenant binding, rotation/revocation operator API and audit tests for all rejected credential states.

## Control plane API roadmap

Current:
- `GET /healthz`
- `GET /api/v1/status`
- `GET /api/v1/events`
- `POST /api/v1/probe`
- `POST /api/v1/node-report`

Planned:
- `POST /api/v1/enroll` (implemented; admin-authenticated, per-node token issued once)
- `POST /api/v1/agents/revoke` (implemented; admin-authenticated credential revocation)
- `POST /api/v1/heartbeat`
- `GET /api/v1/agent/policy` (signed, read-only policy snapshot)
- `POST /api/v1/action-proposals`
- `POST /api/v1/action-approvals`
- `POST /api/v1/action-results`

There will be no generic `/exec` or arbitrary command endpoint.

## Typed operation catalogue (future)

Initial candidate operations: inspect service status, collect diagnostics, reload a named allowlisted service, restart a named allowlisted service, run a named health check, verify backup manifest, restore a named workload from a verified backup after approval.

Only the explicit read-only catalogue (`inspect_status`, `collect_diagnostics`, `verify_backup_manifest`, `run_health_check`) is eligible for read-only authorization. The reversible catalogue is limited to `reload_service` and `restart_service`; each is denied until approval and rollback evidence are present. Unknown operation names and targets are denied by default; proposal targets must be one of NODE01–NODE04 or a validated `service:<slug>` identity. A restart/reload is not enabled merely by being listed. Each operation needs:
- explicit node and service allowlist;
- operator role and step-up authentication;
- approval record independent from requesting agent;
- dry-run plan and impact summary;
- idempotency key and bounded timeout;
- backup/rollback strategy;
- maintenance window where appropriate;
- post-action health check;
- immutable audit evidence.

## Implementation sequence

1. Extend read-only monitoring with a minimal runtime agent and strict telemetry allowlist.
2. Implement per-agent enrollment and signed/replay-protected reports. (Core implementation and unit tests now present; VAULT delivery and operational controls remain.)
3. Move evidence journal to durable IZAKHONO DATA/PostgreSQL storage with backup and restore proof. (Adapter and schema migration are implemented; owner-runtime injection, migration execution and restore proof remain.)
4. Integrate FORTRESS identity and policy decisions.
5. Integrate GUARDIAN and PROVISIONER using explicit contracts. (The read-only owner registry/service bridge, GUARDIAN decision adapter and SENTINEL evidence/incident ingestion are implemented and covered by unit tests; live owner-runtime RPC injection remains.)
6. Add a mobile-friendly owner console and alert routing.
7. Add typed reversible actions behind human approval.
8. Validate on a non-production owned runtime before any production rollout.
9. Migrate each approved workload away from SentinelX only after parity and recovery tests.

## Acceptance gates

- Unit and integration tests pass.
- No secret-bearing telemetry or logs.
- NODE01 identity checker passes.
- Agent rejects untrusted endpoints and unapproved metrics.
- Agent has no inbound listener and no remote execution path.
- Enrollment, revocation and replay tests pass before fleet rollout.
- FORTRESS audit persistence and failure visibility verified.
- Backup restore and journal integrity verified.
- Owner-runtime deployment and live health checks independently evidenced.

## Current release truth

The repository contains the initial read-only SENTINEL control plane, an outbound-only runtime agent and a read-only bridge to the existing IZAKHONO ONE node/service registries. The owner runtime still needs to inject an authorized RPC callable and notification callback into `sentinel.ingest_owned_runtime(...)` on its approved schedule. No production deployment or SentinelX replacement is claimed until the acceptance gates are met.
