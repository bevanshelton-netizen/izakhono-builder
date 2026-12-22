# IZAKHONO Engineering Platform Standard

## Purpose
Establish a reusable, security-first engineering standard for IZAKHONO ONE and every IZAKHONO-owned digital product. This is an original IZAKHONO standard informed by general industry practices; it does not copy another provider's branding, wording, code, or proprietary material.

## Product promise
IZAKHONO designs, builds, operates, and continuously improves secure, dependable, accessible software for African and international customers. Systems must be mobile-first, observable, auditable, resilient, and maintainable.

## Engineering pillars

1. **Core platforms and backend systems**
   - Modular services with explicit ownership and documented interfaces.
   - Event-driven workflows where asynchronous processing improves resilience.
   - Data integrity, idempotency, safe retries, and clear failure handling.
   - Documented recovery objectives and tested backup/restore procedures.

2. **API and partner integration**
   - Versioned APIs, schema validation, authentication, rate limits, and abuse controls.
   - Webhook signature verification, replay protection, idempotency keys, and delivery logs.
   - Explicit partner scopes, data minimisation, and revocable credentials.
   - Sandboxed integration tests before production enablement.

3. **Web and mobile experiences**
   - Mobile-first, responsive, accessible interfaces and installable PWA capability.
   - Consistent design system, clear loading/error/empty states, and graceful low-bandwidth behaviour.
   - Native mobile applications only where device capabilities justify them.
   - Localisation and accessible alternatives for critical journeys.

4. **Security and privacy by design**
   - Default-deny authorisation and least-privilege access.
   - Server-side validation; never trust client-supplied identity, role, price, or status.
   - Secrets held only in approved secret stores; never committed to source control or exposed to clients.
   - Encryption in transit and at rest where supported; key rotation and access review.
   - Threat modelling for sensitive workflows and secure dependency management.
   - Personal data minimisation, retention limits, and auditable administrative access.

5. **Quality and delivery controls**
   - Automated unit, integration, and end-to-end tests appropriate to risk.
   - Static analysis, dependency checks, secret scanning, and build verification.
   - Staging verification and explicit production promotion gates.
   - Rollback plans and release notes for material changes.
   - No claim of deployment, compliance, or production readiness without evidence.

6. **Observability and operational resilience**
   - Structured logs, metrics, traces, health checks, and actionable alerts.
   - Correlation IDs across requests, jobs, and integrations.
   - Monitored queues, retry limits, dead-letter handling, and incident runbooks.
   - Backup/restore drills, disaster recovery exercises, and capacity planning.

7. **Governance and auditability**
   - Record who performed sensitive actions, what changed, when, and the outcome.
   - Separate development, staging, and production permissions.
   - Approval gates for payments, financial decisions, customer communications, data exports, and destructive operations.
   - Maintain evidence for security reviews and applicable regulatory obligations; do not claim certification without independent assessment.

## IZAKHONO-owned infrastructure principle
Inspect and reuse verified IZAKHONO-owned software, services, integrations, and software-defined infrastructure first. NODE01 is software-defined IZAKHONO infrastructure, not a physical machine. Do not introduce laptop, local workstation, or unapproved third-party infrastructure as a production dependency. External providers may be used only when a documented capability gap, security assessment, cost, portability, and exit plan justify them.

## Delivery lifecycle
1. Discover the user and business need; define outcomes and acceptance criteria.
2. Map data classification, threat model, permissions, and regulatory considerations.
3. Design architecture and interfaces; document decisions and dependencies.
4. Implement in small reviewable changes with automated tests.
5. Verify accessibility, security, performance, failure handling, and recovery.
6. Deploy through approved gates; verify the live service and key user journeys.
7. Monitor, respond, learn, and continuously improve.

## Definition of done
A feature is not complete merely because code exists or a deployment reports READY. Completion requires:
- Acceptance criteria met and evidence recorded.
- Tests and security checks passed, with exceptions documented.
- Authorisation and audit behaviour verified.
- Critical user journeys tested on mobile and desktop.
- Operational monitoring and rollback/recovery steps in place.
- Production URL and behaviour independently checked before describing it as live.

## IZAKHONO Prompt Assistant
IZAKHONO ONE must provide a permanent, cross-project Prompt Assistant that:
- Accepts ordinary typed language and voice-to-text input.
- Uses only authorised project context and shows which project context is active.
- Converts a rough intention into a structured prompt: objective, context, scope, deliverables, constraints, dependencies, acceptance criteria, risks, and approval gates.
- Detects ambiguity, contradictions, missing information, unsafe requests, and unrealistic assumptions.
- Asks only the most important clarifying question when required; otherwise makes labelled, reversible assumptions.
- Offers concise, standard, and detailed prompt versions.
- Explains improvements in plain language and includes a learning mode.
- Provides a searchable, editable prompt library with categories, tags, version history, and reusable templates.
- Supports copy/export and, where connected execution tools exist, a preview of the proposed actions.
- Requires explicit user approval before consequential execution, external publication, spending, financial actions, destructive changes, or production deployment.
- Never claims that a prompt was executed, a worker ran, or a task completed unless tool evidence confirms it.
- Applies project-specific policies, entity boundaries, privacy controls, and security rules.

## Initial acceptance tests
- A user can type "I want to start an airline" and receive a structured, editable project prompt with licensing, safety, operations, finance, fleet, staffing, technology, and launch workstreams clearly separated.
- The assistant flags missing jurisdiction, budget, intended operating model, and timeline without fabricating answers.
- A user can select an IZAKHONO project and see the active project context before generating a prompt.
- A user can approve, copy, revise, or save the generated prompt.
- The assistant never executes a consequential action merely because it generated a prompt.
- A saved prompt can be retrieved, edited, versioned, and reused.
- Voice transcription errors are surfaced for confirmation before execution.
- Access to saved prompts is restricted to their authorised owner/workspace.

## Rollout sequence
1. Confirm current IZAKHONO ONE frontend and API architecture; avoid parallel duplicate systems.
2. Build the Prompt Assistant UI and project-context contract.
3. Add authenticated prompt storage with row-level/workspace access controls.
4. Add prompt generation and quality checks through an approved server-side model gateway.
5. Add approval/preview integration with existing command and execution services.
6. Add automated tests, security review, mobile QA, and staged rollout.
7. Verify the production experience before announcing availability.

## Status
This document records the engineering target and implementation requirements. It does not itself mean that the UI, backend, tests, or production deployment are complete.
