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
| GET | /api/young-entrepreneurs/cohorts/:cohortId/lessons | Published age-band lessons | Active enrolment and assigned staff / verified guardian |
| POST | /api/young-entrepreneurs/learners/:learnerId/completions | Record completion | Authenticated facilitator/educator or approved supervised learner flow; server validates lesson and enrolment |
| GET | /api/young-entrepreneurs/learners/:learnerId/portfolio | Private portfolio | Learner's verified guardian and assigned staff according to purpose |
| POST | /api/young-entrepreneurs/learners/:learnerId/projects | Save private project | Approved supervised flow; private by default |
| POST | /api/young-entrepreneurs/learners/:learnerId/projects/:projectId/share | Share to guardian/cohort | Explicit policy and guardian/educator authority; audited |
| GET | /api/young-entrepreneurs/learners/:learnerId/points | Points ledger summary | Verified guardian / assigned educator; read-only |
| GET | /api/young-entrepreneurs/audit | Programme audit records | Programme admin / security-authorised reviewer |

## Mandatory invariants

1. No public learner directory, public child profiles, open chat, direct messages, location sharing, or unknown-adult contact.
2. Guardian access requires a verified link and current consent for the requested processing purpose.
3. Educator/facilitator access requires active cohort assignment and active learner enrolment.
4. Media publication requires its own optional consent; programme participation never implies media permission.
5. Withdrawn consent blocks new processing for that purpose and initiates retention/deletion review.
6. Lesson completion and points awards are calculated by trusted server logic, in one transaction, with unique idempotency keys. A browser cannot award points.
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

This document does not implement route handlers, database row-level security, guardian identity proofing, POPIA notices, retention jobs, incident response, or a production release. Those require code, tests, operator approval, and runtime evidence.
