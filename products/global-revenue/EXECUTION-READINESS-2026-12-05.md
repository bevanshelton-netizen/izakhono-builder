# IZAKHONO Global Revenue Initiative — Execution Readiness
Date: 2026-12-05
Status: Development / pre-launch. No customer-facing service is represented as live.

## Commercial priority
Phase 1: IZAKHONO AI BUSINESS SERVICES.
Phase 2: IZAKHONO COMMERCE LIVE.

The immediate commercial objective is a controlled, paid pilot for an AI receptionist and customer-response service. Do not promise 24/7 live answering, booking, CRM write access, outbound messaging, or payment processing until each connected integration has passed an end-to-end acceptance test.

## Phase 1 pilot scope
- Lead capture and structured enquiry intake.
- Business-hours and after-hours call-flow demonstration using a verified test channel.
- Appointment-request capture; booking confirmation only after a real calendar integration is tested.
- Human handoff and escalation path.
- Audit trail, consent notice, retention policy, and deletion process.
- Owner dashboard showing enquiries, handoffs, failures, and service status.

## Launch gates
1. Software NODE / IZAKHONO-owned runtime: obtain a current eligible-node heartbeat and execution capability. A logical NODE01 identity is software, not a physical host. Do not equate an enrolled execution host with NODE01.
2. Build artifact: build the application image and record its digest; current autonomy evidence reports image-built as pending.
3. Deployment: verify a successful workload execution on an eligible runtime, health endpoint, logs, rollback path, and backup/restore evidence.
4. Telephony: connect a real provider and test inbound call, audio path, routing, timeout, human handoff, and failure handling. Until then, use a clearly labelled demo only.
5. Payments: test iKhokha sandbox/API flow where available; verify webhook signature, idempotency, refunds, reconciliation, and subscription cancellation. Do not collect live payments before owner-approved merchant configuration and successful tests.
6. Security and privacy: complete threat review, secrets handling, access controls, consent wording, data minimisation, retention/deletion, and incident response.
7. Customer acceptance: secure written pilot scope, named business contact, success criteria, support window, and sign-off.

## Commercial packaging — draft, not approved pricing
- Starter: enquiry capture and call summary.
- Growth: receptionist flows, appointment requests, and human handoff.
- Business: multi-location routing, reporting, and integrations.
All prices, usage limits, service-level promises, and contract terms remain subject to unit-economics validation and owner approval. Do not advertise unlimited usage or guaranteed availability without capacity and cost evidence.

## Phase 2 — COMMERCE LIVE
Continue as a separate workstream: merchant onboarding, storefront catalogue, creator/affiliate attribution, commission ledger, refunds/reversals, moderation, fraud controls, and merchant payout reconciliation. Do not activate merchant funds flow until authorised payment partners and compliance controls are verified.

## Current verified blocker (2026-12-05)
The repository autonomy state records kora-workload-execution as waiting with reason `kora-runtime-execution-requires-eligible-node`; workload definition passed, but image `kora-network:portable` remains `pending`, and acceptance is `not-verified`. The latest recorded run increased attempts without resolving this gate. Repeated retries alone are not progress.

## Next engineering action
Stop blind retry loops. Inspect the NODE eligibility decision and image-build pipeline; produce a single diagnostic report identifying the missing runtime capability, image builder, registry, and evidence source. Then implement only the smallest safe correction on this development branch, rerun deterministic tests, and record evidence. Do not change production bindings or deploy externally as a workaround.

## Operating rules
- IZAKHONO-owned infrastructure first; external execution is optional, reversible, and documented.
- Preserve NODE01 as a software platform identity.
- Keep commercial projects isolated and protect customer data.
- No launch, live, deployed, integrated, revenue, or customer claims without direct evidence.
- No production secrets in source control.
- No live payments, customer outreach, commitments, or contracts without the required owner approval.


## Follow-up infrastructure diagnosis — 2026-12-05
A live SentinelX inventory returned zero connected execution hosts. One execution environment remains enrolled but offline; it is not a NODE01 identity and cannot receive operations while disconnected. No connected eligible execution target is currently available through this host-management connection.

The GitHub Actions runs triggered by the readiness-document commit completed successfully:
- NODE01 Architecture Invariant: success.
- IZAKHONO Continuous Execution: success, including static/native Builder checks, NODE registry freshness validation, failover validation and KORA workload/routing gate validation.

These CI results verify repository checks only. They do not prove that a connected execution environment exists, that a container image was built, or that a workload was deployed and accepted.

The workload manifest identifies the KORA source as `bevanshelton-netizen/Downloads`, path `kora-network`, container port 3000, health path `/api/health`. Its target adapter is `izakhono-software-node`; the current adapter is recorded as `vercel`. Preserve the manifest's owned-runtime target and do not switch production routing as a workaround.

### Precise next action
1. Restore an approved, separately managed execution environment to connected/operational status, or provision an approved owned execution environment through the IZAKHONO HOST process.
2. Confirm the eligible-node heartbeat and runtime capabilities from the live control plane.
3. Build `kora-network:portable` from the manifest's declared source and record the immutable image digest.
4. Execute the workload and collect container-started, health-200, runtime-healthy and rollback-ready evidence.
5. Only then continue public-route, DNS/TLS and end-to-end acceptance.

Do not repeatedly rerun the continuous execution loop while the eligible-node prerequisite remains absent. Do not reinterpret a green CI run as a live deployment.
