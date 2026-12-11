# I-BANK ↔ FORTRESS Risk Adapter Contract — Draft v0.1

## Status
Design-only interface. FORTRESS is not connected to I-BANK in this build. No risk decision is currently being made on live customers or transactions.

## Responsibility split
- I-BANK owns customer context, consent capture, customer notices, support and the final product workflow.
- I-PAY owns payment orchestration and enforces its own payment release gate.
- FORTRESS provides a separately authenticated risk signal and explainable control outcome within the agreed purpose.
- The authorised sponsor bank retains its own mandatory fraud, AML/CFT, sanctions and transaction-monitoring responsibilities. FORTRESS does not replace them.

## Proposed request
A risk assessment request should contain only the minimum necessary fields:
- request_id and idempotency_key
- subject_reference and/or transaction_reference (opaque, non-public identifiers)
- assessment_type (e.g. account_access, payment_intent, payee_change)
- amount_minor and currency only when relevant
- channel and event timestamp
- consent_or_legal_basis_reference
- policy_version and requesting_service

Do not send raw credentials, full card data, unnecessary identity documents, contact lists, precise location histories or unrelated behavioural profiles.

## Proposed response
- assessment_id and policy_version
- outcome: allow, review or deny
- risk_band: low, elevated or high
- reason_codes: bounded machine-readable codes
- controls_required: step_up_authentication, manual_review or hold_for_authorised_partner
- assessed_at, expires_at and source
- human_review_required and appeal_or_support_reference where applicable

Responses must be advisory within the agreed product boundary. A deny or hold must not be represented as a legal determination. High-impact adverse outcomes require a documented human-review and customer-support path.

## Privacy and fairness
- Purpose limitation, data minimisation and retention limits.
- No advertising, profiling for marketing, sale of risk data or unrelated cross-product tracking.
- No covert surveillance or inference of sensitive traits.
- Test false positives, false negatives and disparate impact using lawful, appropriately governed test data.
- Provide reason codes that support investigation without exposing exploitable detection thresholds.
- Restrict access, log all access and decisions, and support correction and appeal workflows.

## Reliability and security
- Service-to-service authentication, short-lived scoped credentials and signed requests/responses.
- Correlation IDs, strict schemas, bounded payloads, replay protection and rate limits.
- Fail closed for payment release: if FORTRESS is unavailable, I-PAY's configured safe policy must prevent release or route to an authorised manual review; no bypass.
- Do not retry non-idempotent operations without a stable idempotency key.
- Preserve immutable decision records with model/rule version and evidence references, subject to retention policy.

## Certification gates
Threat model, privacy impact assessment, approved lawful purpose, data-flow map, risk-policy approval, model/rule validation, false-positive review, human escalation, incident response, penetration testing and end-to-end integration tests are required before production use.

Until then, use synthetic fixtures only. No live customer or payment data may be sent to FORTRESS.
