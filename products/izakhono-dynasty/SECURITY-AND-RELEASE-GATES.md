# DYNASTY pilot — security and release gates

The market demonstration is deliberately separate from a production family vault.

## Current pilot boundary

- Static sample records only.
- Public enquiry captures limited contact information after explicit consent.
- Enquiry data is visible only through the owner-authorised API route.
- No document upload, asset valuation, identity-document, banking or trust data collection.
- No third-party analytics, advertising scripts or tracking cookies.
- Public demo cannot create customer accounts or access family records.

## Required before enabling confidential customer records

1. Tenant identity must come from verified server-side authentication, never a client-supplied tenant identifier.
2. Enforce tenant isolation at the API and database layers, including forced row-level policies where supported.
3. Define encryption at rest and in transit, key custody, rotation, recovery and separation of duties.
4. Implement MFA, secure session lifecycle, invitation verification and least-privilege family/adviser roles.
5. Add immutable access and administrative audit events with tamper-evident retention.
6. Perform independent penetration testing and remediate all critical/high findings.
7. Test backup integrity and restoration into an isolated environment.
8. Complete POPIA privacy notices, operator agreements, retention schedules, access/correction/deletion processes and cross-border transfer review.
9. Establish contractual boundaries: IZAKHONO is not the family's lawyer, trustee, fiduciary, investment adviser or custodian by virtue of providing this software.
10. Complete customer acceptance and written owner approval before production activation.
11. Verify request-size enforcement, same-origin policy, trusted proxy identity and durable rate limits at the owned edge; do not rely on process-local memory throttles.
12. Keep all enquiry activation variables unset until the full privacy and retention controls are operational and the owner approves activation.

## Enquiry data controls

The public enquiry route is disabled by default and returns HTTP 503 unless all of the following are explicitly configured: `DYNASTY_ENQUIRIES_ENABLED=true`, `DYNASTY_PRIVACY_NOTICE_APPROVED=true`, a non-empty `DYNASTY_PRIVACY_CONTACT`, a non-empty `DYNASTY_RETENTION_POLICY_VERSION` and a non-empty `DYNASTY_PROCESSING_LOCATION`. The demonstration form is disabled in the UI. Do not configure these values until the full POPIA notice, responsible-party privacy contact, hosting/processing location, lawful basis, retention/deletion workflow and access logging have been reviewed and verified. When enabled, the route stores only name, organisation, business email, optional phone, enquiry category, short message, consent timestamp and notice version. The form warns users not to submit sensitive information. The owner-only retrieval route is not a substitute for a formal CRM retention/deletion process. The in-process per-edge-IP throttle is best-effort only; it is not a durable abuse-control boundary and must not be represented as production-grade rate limiting. Before any public promotion, implement and test persistent edge/API throttling on IZAKHONO infrastructure, trusted client identity injection (strip untrusted forwarded-IP headers), retention/deletion workflows, access logging and an operational privacy contact.

## Release status

This branch is a code proposal. It is not merged, deployed or security-certified. CI passing is necessary but does not prove a live service or production security.
