# NODE01-SW — Owned Execution Plane
## Product architecture: absorb and improve the AI Commander capability set

**Status:** Architecture specification / implementation backlog  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Product surface:** IZAKHONO ONE Command Centre  
**Core component:** NODE01-SW (software-defined infrastructure, not a physical device)

## 1. Product decision

IZAKHONO will build its own controlled execution plane into NODE01-SW and expose it through IZAKHONO ONE. The goal is to absorb the useful capability pattern demonstrated by AI Commander—remote command execution, background jobs, fleet operations, machine/server inspection and controlled file movement—without making AI Commander or another third party a required part of the production architecture.

AI Commander is a benchmark only. Do not copy its branding, interface, code, proprietary protocol, or claims.

NODE01-SW remains portable across authorised Linux servers, VMs, cloud hosts, workstations and future dedicated infrastructure. A physical computer is an execution substrate, not the identity or definition of NODE01.

## 2. Capability set to absorb

1. **Remote operations:** inspect approved hosts and services; execute approved operational tasks remotely.
2. **Durable background jobs:** submit, detach, monitor, cancel and retrieve logs/results for long-running jobs; jobs survive chat closure, API restarts and transient network loss.
3. **Fleet management:** group nodes by environment, role, region and capability; run staged operations across selected nodes with concurrency limits and rollback.
4. **Runtime diagnostics:** CPU, memory, storage, process, service, container, network reachability and application health checks.
5. **Build and deployment orchestration:** run reproducible build/test/deploy pipelines against explicit source revisions and deployment targets.
6. **GPU/accelerator inventory:** detect supported accelerators and report capacity; reservation/scheduling only after resource isolation and quota controls exist.
7. **Optional file exchange:** scoped, time-limited, encrypted artifact transfer with size/type limits, malware scanning where available, and audit trails.
8. **Optional screen evidence:** explicit, time-limited screenshot capture only where a user has enabled it; no continuous surveillance or hidden capture.

## 3. Improvements over the benchmark

### 3.1 Owned-first control plane
- NODE01-SW is the authoritative execution service.
- IZAKHONO ONE communicates with NODE01-SW through a versioned, authenticated API.
- No mandatory third-party relay, account, telemetry service or hosted command broker.
- Optional external connectors are adapters, disabled by default and removable without changing the core.

### 3.2 Safer execution model
- No unrestricted shell endpoint.
- Expose typed operations and reviewed task recipes first: health checks, logs, service status, builds, tests, deployments, backups and maintenance.
- Every operation has a declared capability, target scope, timeout, resource ceiling and risk class.
- Commands are denied by default unless an approved task definition and policy permit them.
- Separate read-only diagnostics from state-changing operations.
- Destructive, privileged, production-impacting or cross-fleet actions require explicit owner approval at execution time.
- No default root execution. Use a dedicated non-root service identity, narrowly scoped OS permissions and per-workload isolation.
- Never accept shell text, scripts or executable payloads from an untrusted model response without validation and policy approval.

### 3.3 Durable and observable jobs
- Persistent queue and job state in the owned control/data layer; do not rely on an in-memory Map.
- States: SUBMITTED -> VALIDATING -> AWAITING_APPROVAL -> QUEUED -> RUNNING -> SUCCEEDED | FAILED | CANCELLED | EXPIRED.
- Store job owner, target node IDs, task/version, parameters, approvals, timestamps, exit status, bounded logs, result references and correlation IDs.
- Idempotency keys prevent duplicate deployments and repeated destructive operations.
- Heartbeats, lease expiry, retry policy, dead-letter handling and cancellation semantics.
- Jobs must continue independently of the chat session.

### 3.4 Fleet safety
- Canary first, then staged rollout, with configurable concurrency and health gates.
- Automatic pause on error-rate, health, resource or security-posture regression.
- No fleet-wide mutation by default.
- Rollback requires a known-good revision and a tested rollback procedure.
- Node loss never silently marks a job complete.

### 3.5 Security and privacy
- Mutual TLS or equivalent strong node identity, short-lived scoped tokens, rotation and revocation.
- Bind each node identity to owner, environment and permitted workload scopes.
- Secrets stay in the approved secret store; never return secrets to chat, logs or job output.
- Encrypt job payloads and artifact transfer in transit and at rest.
- Minimise retained output; configurable retention and owner-controlled deletion.
- Immutable audit events for actor, approval, policy decision, node, operation, revision and outcome.
- No behavioural tracking, profiling, advertising IDs or unrelated telemetry.
- Rate limits, request signing, replay protection, payload limits and network egress policy.

## 4. Architecture

IZAKHONO ONE Command Centre -> IZAKHONO CONTROL API -> NODE01-SW Control Plane -> NODE01 Execution Runtimes

Supporting components:
- **Node Registry:** node identity, environment, labels, capabilities, health, version and security posture.
- **Policy Engine:** allow/deny rules, approval requirements, scope and risk classification.
- **Job Orchestrator:** durable queue, leases, retries, cancellation, concurrency and rollout state.
- **Execution Adapter Interface:** typed adapters for process tasks, containers, build systems, service managers and approved infrastructure APIs.
- **Artifact Service:** scoped, expiring artifact references; binary data does not pass through chat transcripts.
- **Evidence/Audit Store:** append-only event history and signed execution receipts.
- **Health/Reconciliation Loop:** compare desired and reported state; mark drift and degraded nodes.

A node agent initiates outbound authenticated connections to the owned control plane where inbound reachability is unavailable. Direct private networking is preferred where available. Any relay is optional, replaceable and must not retain command content.

## 5. API contract (proposed, versioned)

- GET /api/v1/nodes — list nodes visible to the caller.
- POST /api/v1/nodes/enrolment-tokens — create a short-lived, one-use enrolment token (owner/admin only).
- POST /api/v1/nodes/register — register a node using an enrolment proof.
- POST /api/v1/nodes/{id}/heartbeat — report health, capabilities and agent version.
- GET /api/v1/nodes/{id}/health — return current health and security posture.
- POST /api/v1/jobs — submit a typed task with target scope and idempotency key.
- GET /api/v1/jobs/{id} — inspect state and result metadata.
- POST /api/v1/jobs/{id}/cancel — request cancellation where supported.
- GET /api/v1/jobs/{id}/logs — retrieve bounded, redacted logs.
- POST /api/v1/approvals/{id}/decision — record an authenticated approval/denial.
- GET /api/v1/fleet/{group}/status — fleet health and active rollout summary.

The existing v0.1 /api/v1/jobs endpoint is only a lightweight in-memory placeholder. Do not treat it as durable execution, remote command capability or production-ready orchestration.

## 6. IZAKHONO ONE experience

Add a Command Centre area named **Operations** with:
- Node Fleet: online/degraded/offline nodes, role, environment, region and capability.
- Job Centre: queued/running/completed/failed jobs, progress, logs, cancellation and result links.
- Run Task: task catalogue with plain-language descriptions, target selector, risk label, preview and approval step.
- Deployments: source revision, environment, staged rollout, health gates and rollback evidence.
- Security & Audit: approvals, policy decisions, credential rotation, access history and audit export.
- Resource Monitor: CPU, memory, storage, containers and supported accelerators.

AI may explain, plan and prepare a task. The policy engine—not the model—authorizes execution. The UI must show the exact target, action, scope and expected impact before approval.

## 7. Delivery sequence and acceptance gates

### Phase 0 — Foundation hardening
- Replace in-memory job state with persistent storage.
- Add authentication, node identity, policy checks and audit correlation.
- Keep arbitrary shell execution disabled.
- Add unit, integration and failure-recovery tests.

### Phase 1 — Read-only fleet operations
- Node enrolment, heartbeats, capability inventory and health diagnostics.
- Read-only service/container/log inspection through typed adapters.
- Acceptance: revoked, unknown, unhealthy or out-of-scope nodes cannot be queried.

### Phase 2 — Approved task execution
- Task catalogue, non-root runner, sandboxing, approvals, timeouts and bounded output.
- Acceptance: unapproved or malformed tasks fail closed; no secret appears in output.

### Phase 3 — Durable jobs and build pipelines
- Detached jobs, restart recovery, idempotency, cancellation, logs and build/test workflows.
- Acceptance: jobs survive API/chat restarts without duplicate execution.

### Phase 4 — Deployment and fleet orchestration
- Canary rollout, concurrency controls, health gates, rollback and evidence receipts.
- Acceptance: a failed canary halts rollout; no deployment is called live without revision and health verification.

### Phase 5 — Advanced capabilities
- Scoped file transfer, accelerator scheduling, optional screen evidence and third-party adapters.
- Each capability requires a separate threat model and opt-in.

## 8. Non-goals and hard boundaries

- Do not make a specific laptop, workstation or single host the NODE01 identity.
- Do not install or depend on AI Commander as the core execution layer.
- Do not grant an AI unrestricted root, administrator or production-shell access.
- Do not run unreviewed model-generated scripts directly.
- Do not expose open inbound management ports as a default.
- Do not claim remote execution, durable jobs, fleet control or production deployment until the corresponding acceptance tests pass.
- Do not change existing production routing, DNS, secrets, databases or deployments as part of this specification-only commit.

## 9. Current implementation truth

The repository currently contains a software-defined NODE01-SW v0.1 service with health, node identity, workspace registration and a lightweight in-memory job placeholder. Its own README explicitly defers persistent queues, authentication, observability and policy-controlled runtime adapters. This specification defines the upgrade path; it does not claim those capabilities have already been implemented.

## 10. Implementation progress — 13 December 2026

### Implemented in source (not yet promoted to production)

- NODE01-SW runtime upgraded to v0.2.0.
- Durable local job state written atomically to the mounted NODE01 data volume.
- Interrupted allowlisted jobs are recovered after process restart.
- Idempotency keys, job status, bounded logs and queued-job cancellation are supported.
- Task allowlist currently contains read-only `node.inspect` and low-risk `workspace.create`.
- Every API route except minimal readiness requires a bearer token; non-loopback binding is blocked without a token.
- Container runs as the unprivileged Node user, with a health check and loopback-only host port mapping.
- IZAKHONO ONE persistent node store and gateway now expose authenticated node registration and full/ready node listing routes.

### Verification and promotion status

- A dedicated GitHub Actions workflow now runs runtime tests, builds the non-root image and performs a container smoke test.
- The first CI attempts exposed a task-catalogue source-formatting error and a container data-root environment handoff error. Both were corrected.
- GitHub Actions run `49102955988`: **NODE01-SW durable runtime tests, non-root image build and container smoke test all passed**. The separate legacy `internal/node01-runtime` contract tests, image build and canary also passed in the same workflow.
- The live Supabase `one.node_registry` and `one.node_events` tables exist, but the node registry and node-agent credential tables currently contain no enrolled agent records. No production node is therefore claimed as connected.
- No production deployment, DNS change, service restart, node enrolment or credential rotation has been performed by this source-code work.

### Remaining gates

1. Obtain a successful CI result for NODE01-SW v0.2.0.
2. Provision a dedicated IZAKHONO control credential and a node-specific credential; do not reuse credentials belonging to other integrations or businesses.
3. Connect the gateway to the authorised NODE01-SW agent through a reviewed, outbound-first protocol.
4. Add persistent shared job orchestration, approvals, node heartbeat expiry, revocation and audit evidence.
5. Add the IZAKHONO ONE Operations interface and verify read-only fleet operations.
6. Add reviewed execution adapters and staged deployment controls only after the security and recovery tests pass.


## 11. Outbound-first agent heartbeat — implementation progress

The root `node01/` runtime now includes an outbound heartbeat agent. When all three environment variables are present, the runtime initiates HTTPS-capable outbound POST requests to the IZAKHONO ONE gateway; no inbound management port is required on the node. The agent reports node ID, health, source revision, runtime version, platform, architecture and its typed capability list. It uses the node-specific bearer token, request timeouts, bounded retry cadence and logs only acknowledgement/retry state (never credentials or host payloads).

Required runtime configuration:
- `IZAKHONO_CONTROL_PLANE_URL`: base URL of the IZAKHONO ONE gateway.
- `NODE01_NODE_ID`: previously registered node ID.
- `NODE01_AGENT_TOKEN`: dedicated token mapped to that exact node in the gateway's node-token configuration.
- Optional `NODE01_HEARTBEAT_INTERVAL_MS` (minimum effective interval 10 seconds) and `GIT_COMMIT_SHA`.

The agent does not self-register, create credentials, execute remote workloads, or fetch jobs. An owner must first register the node and provision a dedicated node token through an authorised secret-management process. The gateway must be reachable over outbound HTTPS. The existing gateway heartbeat handler currently persists health and revision; reported runtime/capability fields are informational until the registry schema and validation contract are extended.

### Verification boundary

The outbound client and its request contract have dedicated automated tests included in `npm test`. This is an agent transport foundation only. It is not yet a durable shared job queue, remote task delivery, mTLS identity, token rotation service, or a production-enrolled node. Do not enable the environment variables on production until dedicated credentials are provisioned and the gateway route is deployed and verified.


## 12. Durable shared job queue — source implementation

A dedicated migration has been added at `supabase/migrations/20261213123136_node_execution_jobs.sql`. It defines `one.node_jobs` and `one.node_job_events`, enables RLS, revokes browser-role access and grants table/function access only to `service_role`. Its `one.claim_node_job` function uses `FOR UPDATE SKIP LOCKED`, node readiness and a fresh 90-second heartbeat check, a bounded lease, and a maximum-attempt policy. Expired leases can be reclaimed; exhausted attempts become expired.

The Supabase adapter now supports job creation, lookup, listing, approval, cancellation, event recording and atomic claim RPC. The IZAKHONO ONE service adds authenticated owner submission/list/get/approve/cancel operations and node-token-authenticated claim/completion operations. The gateway exposes `POST /api/jobs`, `GET /api/jobs`, `GET /api/jobs/{id}`, `POST /api/jobs/{id}/approve`, `POST /api/jobs/{id}/cancel`, `POST /api/nodes/{id}/jobs/claim`, and `POST /api/nodes/{id}/jobs/{job_id}/complete`. Completion requires the same node identity and lease owner that claimed the job; result payloads are bounded.

Current allowlist is deliberately narrow: `node.inspect` (queued without a mutation approval) and `workspace.create` (held in `awaiting_approval` until owner approval). The workspace name is validated against a conservative identifier pattern. No arbitrary shell task exists.

### Important promotion boundary

The queue and private-schema RPC bridge migrations are applied to the live Supabase project. The `izakhono-one-api` Edge Function is deployed at version 24. The NODE01 outbound agent uses the deployed Edge Function's authenticated `node_control` envelope for heartbeat, job claim and lease-owner completion. It reuses the local runtime's typed task executor, forwards only allowlisted task IDs, uses the shared job ID as an idempotency key, and does not open an inbound management port. The queue schema remains in private schema `one`; service-role-only SECURITY INVOKER RPCs are the only PostgREST bridge. CI passed for the NODE01-SW runtime and sovereign NODE01 contracts. Production execution is not yet end-to-end verified: the node registry is empty, no dedicated node-agent credential is provisioned, and no heartbeat has been received.


## 13. NODE01 outbound execution agent — implementation added

The NODE01-SW runtime starts an outbound-only agent when `IZAKHONO_CONTROL_PLANE_URL` (the deployed HTTPS Edge Function URL), `NODE01_NODE_ID`, and the node-specific `NODE01_AGENT_TOKEN` are supplied. It sends authenticated heartbeats, claims one shared job at a time, executes it through the local typed executor, and reports completion using its unique process-instance lease owner. Requests are sent to the Edge Function as `action: node_control` envelopes carrying the internal `/api/nodes/{node_id}/...` route; no inbound remote-management port is opened.

The shared task executor currently supports only `node.inspect` and `workspace.create`. Workspace creation derives a stable workspace suffix from the shared job UUID, making retry after a lost completion response idempotent. The agent does not execute shell commands or accept arbitrary scripts. Compose and README now expose the optional outbound settings without requiring them for local-only operation.

Tests now cover heartbeat payloads, outbound job claim, typed execution, completion reporting and deterministic workspace replay. CI passed on commit `2dd65ffdc978dbfa0551d466d13bec6f84e50a8b`. The migrations and Edge Function are deployed. Production still requires a real software node to be registered, a dedicated node token to be issued, the runtime secret to be installed, and a fresh heartbeat to be independently observed.


## 14. Credential handoff alignment

The NODE01 gateway's agent-authentication path now verifies the SHA-256 hash of the presented node token against the active, non-revoked `one.node_agent_credentials` record using the Supabase service-role adapter and a constant-time hash comparison. This aligns the standalone gateway with the existing owner registration flow in the `izakhono-one-api` Edge Function, which returns a newly generated node token once and persists only its hash. The old JSON environment token map remains a compatibility fallback only for stores without the database credential verifier; the production Supabase store uses the database verifier. The gateway no longer requires a raw node-token map at startup.


## 15. Owner Command Centre integration

The IZAKHONO ONE owner Command Centre source now includes node registration, a one-time agent-token display/copy panel, node health and security posture, a typed job submission form, queued-job visibility, approval and cancellation actions. The browser calls the owner-authenticated `izakhono-one-api` Edge Function; it does not receive the Supabase service-role key. The Edge Function performs server-side owner authentication, FORTRESS checks, node freshness checks, job allowlisting, audit-before-activation and approval gates. The Edge Function overview reports node fleet and job queue availability separately so an unapplied queue migration is shown as unavailable rather than as an empty healthy queue.

A separate owner security review action requires all nine baseline controls to be explicitly attested before the node's security posture can be marked ready. The resulting metadata is labelled `owner_attested` and `independent_verification:false`; it is an owner attestation, not proof from an independent assessor. Only after a fresh agent heartbeat and ready security posture will the node appear as a job target.

The Command Centre and Edge Function are deployed. The owner shell is served at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api?command_centre=1`. The durable queue and private RPC bridge migrations are applied. Do not treat remote execution as live until a software node is registered, its dedicated credential is installed, and a fresh heartbeat and real job round-trip are verified.


Credential lifecycle controls are also present in the owner Edge Function and Command Centre: owners can rotate a node's agent token (new raw token displayed once) or revoke it. Rotation updates the active hash in `one.node_agent_credentials`; the prior token immediately stops authenticating. No SFG control credential is reused.


## 16. Database and Edge Function release evidence

- Applied migrations: `node_execution_jobs`, `node_execution_jobs_private_rpc`, and `node_execution_jobs_private_rpc_fix`.
- Queue tables `one.node_jobs` and `one.node_job_events` have RLS enabled; `anon` and `authenticated` have no table access.
- `public.iz_one_node_jobs_control` is `SECURITY INVOKER`; execute is revoked from `PUBLIC`, `anon` and `authenticated`, and granted only to `service_role`. Its actions are explicitly allowlisted.
- Supabase verification confirmed the RPC can list the private queue as `service_role`; a transaction-scoped integration probe exercised job creation, activation, lease claim, completion, approval, cancellation and agent-credential rotation/revocation, then rolled back all probe records.
- Hosted `izakhono-one-api` Edge Function is ACTIVE at version 24, with `verify_jwt=false` matching the existing function configuration. The handler performs its own verified owner-session or node-agent credential authentication.
- No node is currently registered; the registry and queue are empty. No production node token has been issued and no remote task has run.


## 17. Existing managed NODE01 heartbeat is not a worker

The project also has a pre-existing scheduled `node01-control-plane-heartbeat` job running every minute. At the time of inspection, its latest worker heartbeat was healthy and ten observations had been recorded in the preceding ten minutes. The corresponding control-state record explicitly reports `role=software-defined-control-plane`, `host_dependency=none`, `execution_status=control-plane-only`, `worker_status=not-attached`, and `public_status=not-live`. This is valid managed control-plane liveness, but it must not be conflated with a connected NODE01-SW execution agent. The new `one.node_registry` remains empty until an independently commissioned software runtime registers and authenticates.
