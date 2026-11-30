# IZAKHONO Control Centre

**Purpose:** The portfolio-owned operations console and automation layer for IZAKHONO infrastructure and applications.

**Position:** This is an IZAKHONO-native replacement for relying on a third-party server-management dashboard. It builds on IZAKHONO HOST and Runtime Fabric; it does not replace the existing runtime or silently introduce another hosting vendor.

## Product promise

An owner can request an operational outcome in plain language. The Control Centre converts that request into a typed, auditable plan; checks policy and prerequisites; executes permitted actions through IZAKHONO-owned adapters; verifies the result; and reports evidence and any remaining human decision.

The Control Centre must never imply that it can create compute capacity, change registrar/DNS ownership, access private credentials, or perform a physical-world action unless the relevant account, authority, API and runtime connection are actually available.

## Architecture

1. **Owner Console** — responsive web interface for portfolio status, sites, nodes, deployments, incidents, backups, approvals and audit history.
2. **Command Gateway** — accepts natural-language requests, classifies intent and creates typed operations. Natural language is never executed as shell input.
3. **Policy & Approval Engine** — checks role, scope, risk, cost, environment and approval requirements before execution.
4. **Operations Orchestrator** — durable jobs, idempotency keys, retries, deadlines, cancellation and rollback metadata.
5. **Node Agent Protocol** — mutually authenticated, least-privilege node agents exposing a narrow, versioned action API. No arbitrary browser-to-shell access.
6. **Provider Adapters** — replaceable adapters for compute providers, DNS registrars, certificate issuers, email, object storage and source mirrors. Provider adapters are optional; the owned runtime remains canonical.
7. **Evidence Ledger** — append-only operation events, signed release identities, health results, checksums, approvals and timestamps.
8. **AI Operations Team** — specialist agents for infrastructure, deployment, database, security, backup/recovery, monitoring and application QA. Agents propose and execute only within policy.
9. **Notification Service** — concise incident and completion notices through configured channels.

## Core capabilities

- portfolio-wide inventory of applications, logical nodes and separately identified execution hosts;
- host onboarding, read-only preflight and node certification;
- immutable build/release promotion across approved hosts;
- typed deploy, restart, scale, backup, restore, DNS and certificate workflows;
- health, resource, uptime, TLS, DNS and application acceptance monitoring;
- incident triage, diagnostics, remediation proposals and policy-bounded self-healing;
- backup verification and scheduled restore drills;
- secrets references and secret rotation workflows without exposing secret values to the AI or browser;
- cost visibility and explicit spend approvals;
- full audit history and downloadable evidence reports.

## Operational state model

Every operation uses:
`DRAFT → POLICY_CHECK → AWAITING_APPROVAL | READY → RUNNING → VERIFYING → SUCCEEDED | FAILED | ROLLED_BACK`

Every result must include the requested target, actual target, action, actor/agent, policy decision, approval reference where required, start/end times, output summary, verification evidence and rollback status.

## Autonomy levels

- **L0 Observe:** inventory, health checks, diagnostics and reporting.
- **L1 Recommend:** prepare plans and change sets; no mutations.
- **L2 Approved execution:** execute a specific owner-approved change.
- **L3 Bounded automation:** automatically execute pre-authorised, reversible, low-risk runbooks within explicit limits.
- **L4 Emergency containment:** narrowly scoped protective actions such as removing a failing node from traffic, only where pre-authorised and independently verified.

The default for new infrastructure is L0/L1. The owner can grant bounded permissions per environment and action. No blanket unrestricted root access.

## Mandatory safety boundaries

- No spend, resource provisioning, paid plan change or provider commitment without explicit approval.
- No production DNS cutover, destructive migration, database reset, data deletion, restore-overwrite, payment activation or credential rotation without explicit approval.
- No secrets in prompts, logs, browser storage, source control or evidence output.
- No arbitrary shell command from a natural-language request. Use typed, allowlisted operations.
- No production action against an unverified host identity.
- No deployment promotion without immutable artifact identity, health checks and rollback plan.
- No "live", "healthy", "backed up" or "secure" status without fresh, attributable evidence.
- CI success, repository configuration and a logical node name are not proof of a running production host.
- Fail closed when evidence is stale, missing, conflicting or unverifiable.

## Delivery sequence

1. **Foundation:** product contract, operation state model, policy matrix, audit schema and threat model.
2. **Read-only MVP:** portfolio inventory, runtime health, deployment history, incidents and evidence viewer.
3. **Controlled execution:** node-agent protocol, job queue, approvals, deployment and service lifecycle runbooks.
4. **Reliability:** backups, restore drills, failover, alerting and bounded self-healing.
5. **Portfolio expansion:** reusable adapters and specialist AI operations agents across all IZAKHONO products.

## Existing foundations to reuse

- `products/izakhono-host` — owned hosting control plane and native runtime.
- `infra/runtime-fabric` — logical node identity, host separation and runtime certification.
- FORTRESS — identity, secrets, authorization, audit and security policy.
- IZAKHONO Builder — immutable build/release artifacts and verification.

Do not create a second competing hosting control plane. The Control Centre is the owner-facing operations and automation layer over these foundations.

## Honest deployment boundary

Source code and CI can be built and tested independently. Actual production operation still requires an approved execution host, network reachability, configured credentials held outside chat, and owner-controlled account access. The system must expose these as explicit prerequisites rather than repeatedly asking the owner to troubleshoot opaque third-party dashboards.


## Foundation artifacts

- `console/index.html` — responsive, read-only owner dashboard shell.
- `console/validate.mjs` — dependency-free dashboard contract and JavaScript syntax validation, run by Builder CI via `npm run control-centre:validate`. It starts in an explicit unconnected state and only renders values returned by the API. It accepts verified or partial snapshots and keeps unavailable values unknown.
- `API-READ-ONLY-MVP.md` — read-only overview endpoint contract with per-source evidence status.
- `NODE-AGENT-PROTOCOL-V1.md` — host identity, mutually authenticated agent channel, signed typed job envelope and narrow operation allowlist.
- `operations.mjs` / `operations.test.mjs` — dependency-free typed operation-envelope validation, allowlisted action names, expiry checks, explicit separation of request data from trusted policy decisions, and fail-closed state-transition gates.
- `operation-store.mjs` / `operation-store.test.mjs` — durable file-backed operation projection with atomic replacement, idempotency-key conflict detection and an append-only event history. The store is a persistence primitive, not an API, approval service or executor; its trusted transition method must remain behind the future policy/approval boundary.
- `owner-bff.mjs` / `owner-bff.test.mjs` — same-origin, read-only overview BFF. It requires a trusted owner-session resolver, an active owner role, strict Origin matching, a server-only HOST token, TLS upstream (except loopback development), bounded response size and no-store responses. Missing identity integration fails closed.
- `OWNER-IDENTITY-INTEGRATION.md` — provider/session trust requirements, owner bootstrap safeguards, resolver contract and explicit unconnected status.
- `operation-service.mjs` / `operation-service.test.mjs` — server-side orchestration boundary that overwrites the requester with a trusted identity, requires injected policy and approval verifiers, enforces four-eyes approval and operation-bound approval proofs, records approval provenance, fails closed on policy errors, and exposes no executor or raw store transition method.
- `POLICY-AND-APPROVAL-SERVICE-V1.md` — trusted adapter contract for immutable policy decisions, distinct approvers, approval expiry/revocation/replay protection, evidence binding and fail-closed behaviour.
- `AUTONOMY-AND-APPROVALS.md` — risk and approval matrix.

## Implementation status

**Built in this foundation PR:** product architecture, policy boundaries, dashboard shell, protected read-only overview endpoint in the existing HOST runtime, API contract, node-agent protocol, typed operation contract, durable operation journal, owner BFF boundary, policy-gated operation-service boundary and their tests wired into Builder CI.

**Not yet implemented or connected:** authenticated owner portal/session integration and deployment wiring for the BFF's trusted owner-session resolver (the secure BFF boundary is implemented but deliberately fails closed until that identity provider is connected), production-integrated job store (the durable local store primitive is built but not yet connected to the runtime), trusted policy-decision/approval service, actual node agent, production execution host, live telemetry and production deployment. The operation contract does not execute jobs or accept client-supplied policy approval.

The dashboard is not a live monitoring service until those connections exist. It must remain honest about unavailable sources.
