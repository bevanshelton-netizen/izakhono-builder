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
