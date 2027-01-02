# HOST ↔ THOR ↔ Shared Provisioner Contract

## Purpose

This document aligns the existing HOST customer-provisioning state machine with THOR's existing release/provisioner adapter. It does not introduce another Provisioner, another release engine, or a new infrastructure provider.

## System boundaries

| System | Owns | Must not own |
|---|---|---|
| THOR | Project brief, build task graph, worker policy, test/review evidence, immutable artifact digest, release request and release record | Provider credentials, infrastructure resource mutation, customer DNS secrets |
| FORTRESS | Identity, authoritative approval, exact approval scope, secrets policy and audit | Build execution or infrastructure provider implementation |
| Shared IZAKHONO Provisioner | Idempotent infrastructure plan, approved resource allocation, deployment orchestration and handover package | Project brief, coding-worker execution or customer-specific payment ledger |
| HOST | Website/mail runtime adapters, tenant configuration, customer domain/site/mail lifecycle and customer acceptance | Replacing THOR's build/release record or creating a second infrastructure allocation engine |
| EDGE | Public ingress, DNS/TLS adapters and routing evidence | Customer billing or source artifact ownership |
| NODE01 | Logical software orchestration identity and task coordination | Physical/virtual execution-host identity |

## Release hand-off

The existing THOR adapter in `products/thor-control-plane/src/provisioner-contract.mjs` is the release hand-off contract:

1. THOR binds the release to project, environment, immutable artifact digest and URI.
2. The target includes a logical NODE identity and a separate runtime-host reference.
3. FORTRESS must independently authorize the exact release scope. A caller-supplied `status: approved` field is not authoritative.
4. The shared Provisioner creates an idempotent plan using `thor-release:<releaseId>`.
5. The Provisioner deploys the exact artifact to the exact runtime-host binding.
6. An independent verifier checks that deployment and artifact identity.
7. The Provisioner creates a handover package linked to verification evidence.
8. THOR records the returned evidence references and release state.

The adapter is fail-closed. Missing authorization, mismatched scope, blocked plan, unconfirmed deployment, failed verification or missing handover stops the release.

## HOST customer lifecycle

HOST's existing state machine remains the customer-service lifecycle:

`PLANNED → PAYMENT_VERIFIED → DOMAIN_READY → DNS_READY → SITE_READY → TLS_READY → MAIL_READY → INTEGRATIONS_READY → ACCEPTANCE_PENDING → LIVE`

This sequence answers a different question from THOR's release state. A release may be verified and handed over without implying that a customer's billing, domain, mail or service acceptance is complete. Conversely, a customer ledger record must never imply that an artifact was built, deployed or verified.

HOST may consume the shared Provisioner's deployment and handover references as evidence when advancing its own site/runtime acceptance. It must still collect its own customer-facing evidence:
- payment state from the authoritative billing/payment record;
- domain ownership and DNS resolution from independent checks;
- HTTPS/TLS verification for the admitted hostname;
- correct tenant content served for that hostname;
- mail acceptance where mail is included in the purchased service;
- backup/restore and rollback evidence for stateful production services.

The HOST `LIVE` transition remains subject to its existing HTTPS, DNS, content and mail acceptance predicate. No deployment response or THOR state alone may set HOST `public_live`.

## Identity rules

- `NODE01` is a logical software identity.
- `runtimeHostRef` is a separate execution-environment reference, independently inventoried and replaceable.
- A logical NODE name does not create, own or prove compute capacity.
- External execution capacity requires explicit owner/FORTRESS authorization and explicit cost approval before use.
- No production provider credentials are passed to THOR browser clients, coding workers or task envelopes.

## Domain isolation

I-CONNECT telecom provisioning, customer payment/onboarding ledgers, domain registration and mail provisioning retain their own product identities and domain state machines. They may consume shared identity, audit, billing or infrastructure capabilities through explicit adapters/events; they are not merged into THOR's release lifecycle.

## Production acceptance boundary

This alignment document and the existing adapter code are not evidence of a live Provisioner or runtime. Production claims require current evidence for the approved execution-host binding, deployed artifact digest, independent health/content checks, DNS/TLS, rollback and backup/restore. No public-live claim is made by this contract.
