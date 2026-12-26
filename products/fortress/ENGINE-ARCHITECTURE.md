# FORTRESS Defensive Engine Architecture

## Mission
Build institutional trust infrastructure that makes cybercrime materially harder to execute and monetize.

## Engine Stack

1. **FORTRESS IDENTITY ENGINE**
   - Identity assurance
   - Account takeover detection
   - Step-up verification orchestration
   - Synthetic identity signals
   - Risk-linked identity lifecycle

2. **FORTRESS DEVICE ENGINE**
   - Device fingerprinting
   - Emulator/root/jailbreak signals
   - Remote-control/RAT indicators
   - Device reputation
   - Session integrity

3. **FORTRESS BEHAVIOUR ENGINE**
   - Behavioural baselines
   - Impossible travel
   - Transaction velocity
   - Session anomalies
   - Behaviour drift detection

4. **FORTRESS TRANSACTION RISK ENGINE**
   - Pre-transaction risk scoring
   - Recipient/merchant risk
   - Amount and velocity analysis
   - Allow / challenge / hold / block decisioning
   - Explainable decision evidence

5. **FORTRESS SCAM SHIELD ENGINE**
   - Authorised-payment scam detection
   - Social-engineering indicators
   - New-beneficiary risk
   - High-pressure transaction patterns
   - User warnings and intervention workflows

6. **FORTRESS NETWORK INTELLIGENCE ENGINE**
   - Privacy-preserving threat indicators
   - Mule-network pattern detection
   - Shared risk signals across participating institutions
   - Cross-merchant intelligence
   - Threat graph analysis

7. **FORTRESS AML ENGINE**
   - Suspicious activity indicators
   - Transaction monitoring
   - Risk-based case generation
   - Investigation workflow
   - Regulatory reporting support

8. **FORTRESS CASE ENGINE**
   - Alert intake
   - Investigation queues
   - Evidence timeline
   - Analyst decisions
   - Escalation and closure
   - Immutable audit trail

9. **FORTRESS RESPONSE ENGINE**
   - Real-time intervention orchestration
   - Account/session restriction signals
   - Payment hold requests where legally and operationally supported
   - Recovery/recall workflow integration
   - Incident coordination

10. **FORTRESS INTELLIGENCE ENGINE**
    - Threat scoring
    - Model/rule orchestration
    - Continuous learning from verified outcomes
    - Champion/challenger testing
    - Human-review controls

## Core Decision Contract

Every high-risk event should produce:

`identity + device + behaviour + context + transaction + network intelligence -> risk score -> decision -> reason codes -> action -> audit evidence`

Allowed decisions:
- ALLOW
- ALLOW_WITH_MONITORING
- CHALLENGE
- HOLD_FOR_REVIEW
- BLOCK
- ESCALATE

No engine may independently create, transfer, custody, freeze, or recover customer funds. Financial actions remain subject to authorised institution/provider capabilities, law, policy and explicit integration contracts.

## Security Principles

- Fail closed for high-confidence security violations.
- Least privilege.
- No browser-held service-role credentials.
- Strong authentication and signed service-to-service requests.
- Idempotent event processing.
- Append-only audit evidence for material decisions.
- Explainable risk reasons for human-reviewable decisions.
- Privacy by design and data minimisation.
- Configurable retention and lawful information-sharing boundaries.
- Human override for consequential decisions where required.
- No autonomous model deployment directly into live financial decisioning without controlled evaluation and approval.


## Authoritative HOST Acceptance Evidence Registry

`evidence-registry.mjs` is the shared FORTRESS registry for HOST acceptance proofs (HTTPS, DNS, content and mail). It is an application service boundary, not a deployed network service.

- Evidence writes require an authenticated actor with `fortress:evidence:write`.
- Each attestation binds a unique evidence reference to a provisioning ID, fully-qualified domain, channel, verification timestamp, issuer and SHA-256 digest of the underlying evidence.
- The configured verifier must validate the issuer's cryptographic signature against FORTRESS-managed trusted issuer keys. Client-supplied `verified: true` flags are not accepted as proof.
- Evidence insertion and its audit event occur in one repository transaction. The production repository must enforce unique evidence references, immutable records, append-only audit history and durable transactions.
- Resolution checks the exact provisioning ID, domain and channel, verifies stored record integrity, and re-verifies the issuer signature.
- FORTRESS `createAcceptanceProof()` resolves all four channels and signs a short-lived Ed25519 proof. HOST verifies that proof against a pinned FORTRESS public key and checks exact provisioning/domain/reference/timestamp binding before it can obtain the record-bound LIVE authorization.

The production PostgreSQL adapter is `postgres-evidence-repository.mjs`, paired with migration `migrations/0001_acceptance_evidence.sql`. It uses a pg-compatible pool, transaction-local `app.tenant_id`, explicit tenant predicates, a single transaction for evidence plus audit insertion, and rollback on failure. The migration enables and forces row-level security and rejects UPDATE/DELETE on evidence and audit rows. The runtime database role must be a non-owner without BYPASSRLS, with only the required SELECT/INSERT privileges; role provisioning and grants are intentionally deployment-controlled.

The repository and signature verifier are injected adapters. This keeps storage and key custody outside the application module and avoids inventing a second database or identity authority. The in-memory repository used in tests is test-only. A production adapter, managed issuer-key lifecycle, authenticated service transport, operational monitoring, backup/restore and deployment evidence are still required before customer use.


## Commercial Products

- FORTRESS API
- FORTRESS BANK
- FORTRESS MERCHANT
- FORTRESS ID
- FORTRESS DEVICE
- FORTRESS SCAM SHIELD
- FORTRESS AML
- FORTRESS COMMAND
- FORTRESS INTELLIGENCE

## Build Standard

Each engine must have:
- typed input/output contract
- deterministic test suite
- adversarial test cases
- telemetry
- audit events
- rollback capability
- documented failure modes
- explicit regulatory boundary
- sandbox mode before production activation

## Strategic Outcome

FORTRESS becomes the defensive nervous system across IZAKHONO PAY, IZAKHONO BANK infrastructure, merchant services and future financial products.

**Objective: make the economics of cybercrime increasingly unattractive while making trusted digital commerce increasingly attractive to institutions, merchants and customers.**
