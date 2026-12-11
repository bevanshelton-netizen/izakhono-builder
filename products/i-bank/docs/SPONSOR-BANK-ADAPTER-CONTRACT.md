# I-BANK Sponsor-Bank Adapter Contract — Draft v0.1

## Status and boundary
This is a design contract only. No sponsor bank has been selected, no agreement is signed, and no bank API is connected. The adapter must not itself perform a regulated banking function. During partner-led entry, the authorised partner remains the legal provider and system of record for every regulated activity assigned to it.

## Design principles
- Keep the adapter independently deployable and versioned; do not couple I-BANK releases to a sponsor bank's private SDK.
- Use a provider-neutral canonical model, with a separate adapter implementation for each contracted partner.
- Fail closed on unavailable, ambiguous, stale or unauthenticated partner responses.
- Do not create synthetic account numbers that could be mistaken for real accounts.
- Store partner references as opaque identifiers; minimise personal and financial data.
- No credentials, access tokens or bank secrets in browser bundles, logs or source control.

## Minimum adapter operations (proposed)
1. `checkCapabilities()` — return the exact capabilities enabled by the signed agreement and environment.
2. `createAccountApplication()` — submit a consented application only where the partner contract permits I-BANK to collect and transmit it.
3. `getApplicationStatus(partnerApplicationRef)` — retrieve partner-authoritative status.
4. `getAccountSummary(partnerAccountRef)` — retrieve only permitted account summary fields.
5. `requestStatement(partnerAccountRef, period)` — retrieve statements only where contract and customer consent permit.
6. `submitPaymentInstruction(instruction)` — disabled by default; may only route to the partner's authorised payment rail under explicit product, legal and operational approval.
7. `getPaymentStatus(partnerPaymentRef)` — retrieve provider-authoritative status.
8. `verifyWebhook(rawBody, headers)` — verify signature, timestamp, event identity and replay window before accepting events.
9. `healthCheck()` — expose dependency health without revealing secrets or customer data.

## Canonical data and state rules
- Monetary amounts are integer minor units with an explicit ISO 4217 currency.
- Every command carries a unique request ID, idempotency key, correlation ID, actor/service identity, consent reference and creation timestamp.
- Preserve partner status and I-BANK display status separately; never silently map an unknown partner state to success.
- Distinguish instruction accepted, processing, provider-confirmed, rejected, reversed and settled. Settlement is a separate evidence record sourced from the partner's authoritative report.
- Record event source, provider reference, received time, occurred time, schema version and verification result.
- Corrections are append-only events; never overwrite the audit history.

## Security and resilience
- mTLS or the partner-approved equivalent; short-lived scoped credentials; audience restriction and key rotation.
- Signed callbacks, strict timestamp tolerance, unique event IDs, replay cache and duplicate handling.
- Per-operation allowlists, rate limits, payload limits, schema validation and timeouts.
- Circuit breaker and bounded retries only for idempotent operations. No blind retry of payment instructions.
- Encrypt data in transit and at rest; restrict access by role and purpose; redact sensitive fields from logs.
- Reconcile partner reports against internal records daily or at the partner-agreed frequency; alert on unmatched, duplicated or late entries.

## Certification gates before any live connection
1. Named authorised partner and executed agreement.
2. Written confirmation of permitted products, roles, customer disclosures and data flows.
3. Partner sandbox credentials and current API specifications.
4. Threat model, privacy assessment, operational risk assessment and legal/regulatory review.
5. Contract tests, negative tests, replay tests, idempotency tests and reconciliation tests.
6. Partner certification and signed production go-live approval.
7. Tested incident response, customer complaints escalation, business continuity and recovery.
8. Evidence-backed public claims and customer terms approved.

Until all gates pass, all operations remain mock-only and money movement remains disabled.
