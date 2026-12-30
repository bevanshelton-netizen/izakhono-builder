# EDU-BUILD API v1 contracts

All endpoints are mounted behind IZAKHONO EDGE and require a Registry/FORTRESS-authenticated session except explicitly public catalogue and application-intake endpoints. Tenant identity is resolved server-side from the verified session. A client-supplied tenant ID is never authority.

## Public

- `GET /api/edu-build/v1/catalogue` — published programmes only. A record must have publication evidence verified by an authorised institutional user. Formal qualifications, occupational qualifications and skills programmes must additionally pass their programme-specific approval evidence gate. The API derives `publication_verified: true` server-side; clients cannot assert it.
- `GET /api/edu-build/v1/catalogue/:programmeCode` — public programme detail, subject to the same publication and approval gates.
- `POST /api/edu-build/v1/applications` — create a draft application with anti-abuse throttling; returns application reference and upload instructions.
- `POST /api/edu-build/v1/applications/:id/submit` — submit after required fields and document metadata pass validation.
- `GET /api/edu-build/v1/applications/:id/status` — applicant verifies ownership using a short-lived, high-entropy application access token; never expose records by sequential IDs.

## Authenticated student

- `GET /api/edu-build/v1/me` — own student profile and current enrolments.
- `GET /api/edu-build/v1/me/dashboard` — dashboard read model, own progress, timetable, notices, finance summary and support counts.
- `GET /api/edu-build/v1/me/enrolments` — own enrolments only.
- `GET /api/edu-build/v1/me/documents/:documentId` — short-lived private object access after ownership and purpose checks.

## Staff

- `GET /api/edu-build/v1/staff/admissions` — role-gated admissions queue.
- `POST /api/edu-build/v1/staff/applications/:id/decision` — decision with reason, actor, timestamp and audit event.
- `POST /api/edu-build/v1/staff/students/:id/activate` — registry activation and student-number issuance; idempotent.
- `GET /api/edu-build/v1/staff/students/:id` — role- and assignment-gated record access.

## Required API behavior

- Validate request bodies against versioned schemas; reject unknown privileged fields.
- Use parameterised SQL and transaction-local tenant context.
- Enforce idempotency for application submission, admission conversion and student-number issuance.
- Apply per-account and per-network throttling to public intake.
- Use private object storage with checksum, content-type and size validation; scan uploads before staff access.
- Do not return internal object keys, audit payloads, private documents or other students' information.
- Every staff decision and privileged read is auditable.
- Return stable error envelopes with correlation IDs and no stack traces.
- Never accept publication verification, qualification approval, tenant identity or staff role as client-supplied authority.

## Error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The application could not be submitted.",
    "correlation_id": "opaque-request-id",
    "field_errors": {}
  }
}
```

## Release gates

Authentication adapter, database role design, RLS integration tests, CSRF/origin policy, upload scanning, backup/restore, rate limits, monitoring, POPIA notice/consent and production smoke tests must pass before live admissions are enabled.
