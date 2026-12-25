# Young Entrepreneurs API contract (draft)

Status: contract only. Routes are not implemented or deployed.

## Authentication and request context

- Adult requests are authenticated by the existing FORTRESS issuer and live-session introspection on the server.
- The application derives the adult principal, programme membership, role, and allowed cohort scope from trusted server-side records. It never trusts browser-supplied role, tenant, learner, points, or consent claims.
- A learner is represented by a programme record, not a FORTRESS login.
- Missing FORTRESS authority, invalid/revoked session, missing membership, or ambiguous scope fails closed.
- All writes require an idempotency key where retry could duplicate an outcome and emit an audit event.

## Routes

| Method | Route | Purpose | Access |
|---|---|---|---|
| GET | /api/young-entrepreneurs/programmes/:programmeId | Programme summary | Active programme adult |
| GET | /api/young-entrepreneurs/learners | Learner list | Verified guardian: linked learners only; educator: assigned cohorts only; programme admin: programme scope |
| POST | /api/young-entrepreneurs/learners | Create learner record | Programme admin / authorised enrolment staff; consent workflow starts pending |
| GET | /api/young-entrepreneurs/learners/:learnerId | Learner profile and progress | Verified linked guardian or assigned educator |
| POST | /api/young-entrepreneurs/learners/:learnerId/consents | Record or withdraw purpose-specific consent | Verified guardian; media consent separate and optional |
| GET | /api/young-entrepreneurs/cohorts/:cohortId/lessons | Published age-band lessons | Assigned staff with active cohort assignment; verified guardian only for linked learner with current programme/data-processing consent and active enrolment |
| POST | /api/young-entrepreneurs/learners/:learnerId/completions | Record completion | Active assigned educator/facilitator only; server validates supervision, current consent, lesson publication and active enrolment |
| GET | /api/young-entrepreneurs/learners/:learnerId/portfolio | Private portfolio | Verified linked guardian with current portfolio-storage consent; assigned staff only for a documented programme purpose and active enrolment |
| POST | /api/young-entrepreneurs/learners/:learnerId/projects | Save private project | Approved supervised flow; private by default |
| POST | /api/young-entrepreneurs/learners/:learnerId/projects/:projectId/share | Share to guardian/cohort | Explicit policy and guardian/educator authority; audited |
| GET | /api/young-entrepreneurs/learners/:learnerId/points | Points ledger summary | Verified linked guardian with current programme/data-processing consent; assigned educator for active enrolment and programme purpose; read-only |
| GET | /api/young-entrepreneurs/audit | Programme audit records | Programme admin / security-authorised reviewer |

## Mandatory invariants

1. No public learner directory, public child profiles, open chat, direct messages, location sharing, or unknown-adult contact.
2. Guardian access requires a verified link and current consent for the requested processing purpose.
3. Educator/facilitator access requires active cohort assignment and active learner enrolment.
4. Media publication requires its own optional consent; programme participation never implies media permission.
5. Withdrawn consent blocks new processing for that purpose immediately; a documented retention/deletion workflow follows. No new completion, portfolio access, or sharing may rely on withdrawn consent.
6. Only an authenticated, actively assigned adult educator/facilitator may record a completion and must explicitly attest that the activity was supervised. Completion and points awards are calculated by trusted server logic, in one transaction, with unique idempotency keys. A browser cannot award points.
7. A learner cannot be read or modified across programme boundaries. All list and detail queries apply the same scope checks.
8. Portfolio visibility is private unless a permitted, explicit share operation is recorded.
9. Responses minimise personal data; avoid exposing birth dates when age band is sufficient.
10. Rate limits, payload limits, CSRF protections for cookie-authenticated writes, and audit events apply to privileged operations.

## Error behaviour

- 401: no valid adult session.
- 403: valid adult but no required membership, guardian link, consent, cohort assignment, or role.
- 404: unknown resource or resource outside caller scope (avoid confirming another programme's learner exists).
- 409: duplicate/idempotency conflict or invalid state transition.
- 422: invalid age band, lesson version, consent purpose, or request payload.
- 503: identity authority or required data service unavailable; fail closed.

## Not covered by this draft

No learner-facing authentication or direct child API credential is permitted in this pilot. The facilitator records supervised learning activity on the learner's behalf.

This document does not implement route handlers, database row-level security, guardian identity proofing, POPIA notices, retention jobs, incident response, or a production release. Those require code, tests, operator approval, and runtime evidence.
