# EDU-BUILD API v1 contracts

The source router is `src/http.mjs`. It is framework-neutral and receives server-side dependencies. All tenant and user context is derived from trusted configuration, a verified Registry/FORTRESS session and the EDU-BUILD user directory. A client-supplied tenant ID, role or user ID is never authority.

## Implemented route handlers (source-level, not live)

- `GET /api/edu-build/v1/health` — basic adapter health response.
- `GET /api/edu-build/v1/catalogue` — published programmes only; requires publication evidence verified by an authorised institutional user. Formal qualifications, occupational qualifications and skills programmes additionally require current programme-specific approval evidence. The PostgreSQL adapter derives `publication_verified: true` server-side; clients cannot assert it.
- `GET /api/edu-build/v1/catalogue/:programmeCode` — public programme detail under the same gates.
- `GET /api/edu-build/v1/me` — returns the authenticated institutional user ID, institution and EDU-BUILD role.
- `GET /api/edu-build/v1/me/dashboard` — student-only dashboard read model: own enrolments, cohort courses, lesson completion, outstanding assignments, released results and announcements.
- `GET /api/edu-build/v1/me/enrolments` — student-only enrolment list scoped by the verified user ID.
- `GET /api/edu-build/v1/me/courses` and `/me/courses/:courseCode` — only published courses available through the student's active cohort memberships; lesson object keys are never returned.
- `POST /api/edu-build/v1/me/lessons/:lessonId/progress` — monotonic progress upsert only for a published lesson in the authenticated student's cohort.
- `GET /api/edu-build/v1/me/assignments` and `/me/results` — own assignments and released results only.
- `POST /api/edu-build/v1/me/assignments/:assignmentId/submissions` — text submission with active-cohort check, attempt limit, due/late-window enforcement, request hashing, transaction-scoped idempotency and audit event. Students may attach scanned PDF/JPEG/PNG evidence to eligible, unmarked submissions through the private assessment-attachment routes.
- `GET /api/edu-build/v1/staff/partners` — institutional partner register, tenant-scoped and restricted to programme management, quality assurance and administrators.
- `POST /api/edu-build/v1/staff/partners` — administrator/programme-manager registration of a prospective workplace organisation; writes an audit event. Registration does not approve the partner, validate an agreement or authorise placements.
- `GET /api/edu-build/v1/staff/partner-sites` — tenant-scoped workplace site review register for programme management, quality assurance and administrators.
- `POST /api/edu-build/v1/staff/partner-sites/{siteId}/status` — reasoned, audited proposed → under review → approved → suspended → closed workflow. Approval is limited to an institution-approved partner and records the authorised reviewer and timestamp; placement creation separately enforces approved site status.
- `POST /api/edu-build/v1/staff/partners/{partnerId}/status` — records a reasoned, audited lifecycle transition: prospective → due diligence → approved, approved → suspended, or suspended → inactive. Approval requires a signed agreement reference and a tenant-scoped private evidence object key; an injected verifier must confirm the object is private and malware-scan clean. Without that verifier, approval fails closed with 503. Status transition is atomic with its audit event. This does not replace programme-specific workplace approval or placement-level controls.
- `GET /api/edu-build/v1/staff/admissions` — role-gated and calls the injected admissions service.
- Academic staff course authoring, cohort management, marking, moderation and result-release routes are implemented with separate role and assignment checks (see the staff routes in the section below).
- `POST /api/edu-build/v1/staff/applications/:id/decision` — admissions-officer decision with accepted, conditionally accepted, declined or documents-required outcome, mandatory reason, transaction-scoped idempotency and immutable audit record.
- `POST /api/edu-build/v1/staff/applications/:id/convert` — admissions officer, registrar or administrator converts an accepted/conditionally accepted application into a student record and pending enrolment; allocates a tenant/year-scoped student number, updates the institutional identity role, records the idempotent conversion and audit event in one transaction. Requires a privacy acknowledgement and a currently published programme; regulated offerings require current programme-specific approval evidence.
- `POST /api/edu-build/v1/me/applications/:id/documents` — same-origin raw PDF/JPEG/PNG upload, streamed with a 10 MB cap and delegated to the mandatory scan/private-storage/document service.
- `GET /api/edu-build/v1/me/documents/:documentId` — returns a short-lived private read result only after the document service checks applicant/student ownership or assigned admissions-staff permission.
- `POST /api/edu-build/v1/applications` — enabled by the fully composed campus runtime only after the approved privacy notice, IZAKHONO EDGE rate limiter and transactional admissions service are injected. Requires same-origin, consent acknowledgement and an `Idempotency-Key`; issues tenant/year `EBI-APP-YYYY-NNNNNN` numbers and accepts only currently published/approval-verified programmes. Identical replays return the original application; changed payload reuse is rejected.
- `GET /api/edu-build/v1/me/finance` — student-only finance summary through an injected finance service.
- `POST /api/edu-build/v1/me/finance/payment-intents` — student-owned invoice payment intent; accepts only invoice ID and idempotency key. Amount and settlement state are server-controlled.
- `POST /api/edu-build/v1/webhooks/ikhokha` — server-to-server callback route; signature and provider status verification remain mandatory in the injected service.
- `GET /api/edu-build/v1/me/support-cases` and `POST /api/edu-build/v1/me/support-cases` — student-owned case list and creation.
- `GET /api/edu-build/v1/me/support-cases/:id/messages` and `POST /api/edu-build/v1/me/support-cases/:id/messages` — student-owned messages; student writes cannot set staff-only visibility.
- `GET /api/edu-build/v1/staff/support-cases` — cases assigned to the authenticated advisor.
- `GET /api/edu-build/v1/staff/support-cases/unassigned` and `POST /api/edu-build/v1/staff/support-cases/:id/assign` — assignment queue and assignment to an active advisor/administrator.
- `GET /api/edu-build/v1/staff/support-cases/:id/messages` and `POST /api/edu-build/v1/staff/support-cases/:id/messages` — assigned staff-only case history and staff replies/notes.
- `POST /api/edu-build/v1/staff/support-cases/:id/resolve` — resolve an assigned support case.
- `GET /api/edu-build/v1/me/workplace-placements` and `GET /api/edu-build/v1/me/workplace-placements/:id/logbook` — student-owned placement and logbook reads.
- `POST /api/edu-build/v1/me/workplace-placements/:id/logbook` — student activity submission; object keys and evidence URLs are never accepted from the client.
- `POST /api/edu-build/v1/me/workplace-logbook/:entryId/evidence` — raw PDF/JPEG/PNG upload (10 MB maximum) for the authenticated student's own submitted entry; the service verifies ownership, scans the bytes, stores the file privately and records only checksum/type/size metadata.
- `GET /api/edu-build/v1/me/workplace-logbook/:entryId/evidence` and `GET /api/edu-build/v1/mentor/logbook/:entryId/evidence` — short-lived signed reads after student ownership or assigned-mentor checks; every read is audited. No permanent/public evidence URL or storage key is returned.
- Student and mentor workspaces provide the corresponding upload, logbook review and private evidence access controls.
- `GET /api/edu-build/v1/mentor/placements` and `GET /api/edu-build/v1/mentor/placements/:id/logbook` — assigned mentor placement and logbook views.
- `POST /api/edu-build/v1/mentor/logbook/:id/verify` — assigned mentor verification of submitted evidence.
- `POST /api/edu-build/v1/me/assessment-submissions/:id/attachments` — student-owned PDF/JPEG/PNG evidence upload, private object storage, checksum and mandatory malware scan; attachments are accepted only while the submission is unmarked and its permitted submission window remains open.
- `GET /api/edu-build/v1/me/assessment-attachments/:id` — ownership/assigned-assessor-gated, short-lived private attachment read URL.
- `POST /api/edu-build/v1/staff/lessons/:id/media` — assigned lecturer/programme-manager lesson media upload (PDF/JPEG/PNG/MP4/MP3/WAV), private storage, checksum and mandatory scan; published lessons are immutable.
- `GET /api/edu-build/v1/lesson-media/:id` — active-class student or authorised course-staff short-lived private read URL; raw object keys are never returned.
- `GET /api/edu-build/v1/partner/dashboard` — partner organisation summary, active membership role, placement totals, pending logbook reviews and approved sites; partner scope is resolved from the authenticated user’s active membership.
- `GET /api/edu-build/v1/partner/placements` — placements for the partner organisation; mentors see only their assigned placements, while partner administrators/coordinators see the organisation’s placements.
- `GET /api/edu-build/v1/partner/sites` — partner-owned site register for partner administrators and placement coordinators.
- `POST /api/edu-build/v1/partner/sites` — proposes a new workplace site for institutional review; partners cannot self-approve a site.
- `GET /api/edu-build/v1/partner/members` — partner administrator view of organisation memberships; no client-supplied partner or tenant ID is trusted.
- `POST /api/edu-build/v1/partner/invitations` — partner administrator issues a one-time, seven-day coordinator/mentor invitation; only a SHA-256 token hash is stored, and email delivery must use the injected IZAKHONO notification service.
- `POST /api/edu-build/v1/partner/invitations/claim` — verifies the Registry/FORTRESS session, tenant, verified email and one-time token; provisions an invited institutional identity and membership that remains inactive pending EDU-BUILD approval.
- `POST /api/edu-build/v1/partner/invitations/:id/revoke` — partner administrator revokes an unclaimed invitation.
- `GET /api/edu-build/v1/staff/partner-memberships/pending` — authorised institutional review queue for invited partner memberships.
- `POST /api/edu-build/v1/staff/partner-memberships/:id/activate` — authorised institutional staff activates the partner identity and membership; partner users cannot self-activate or delegate partner-administrator privilege.
- `POST /api/edu-build/v1/partner/members/:id/revoke` — partner administrator removes a coordinator/mentor from its own organisation; partner administrators cannot remove another partner administrator.
- `POST /api/edu-build/v1/staff/partner-memberships/:id/revoke` — authorised institutional staff can revoke any tenant partner membership; an identity with no remaining active partner memberships is suspended.

- `GET /api/edu-build/v1/staff/courses/:courseId/structure` — assigned staff course, modules, lessons, assignments and cohorts.
- `GET /api/edu-build/v1/staff/courses` — courses assigned to the authenticated lecturer, assessor or moderator.
- `POST /api/edu-build/v1/staff/courses` — programme-manager course creation.
- `POST /api/edu-build/v1/staff/courses/:courseId/staff` — programme-manager assignment of lecturer, assessor or moderator; institutional user role is checked.
- `POST /api/edu-build/v1/staff/courses/:courseId/modules` — assigned lecturer or programme-manager module authoring.
- `POST /api/edu-build/v1/staff/modules/:moduleId/lessons` — assigned text/interactive/live-session lesson authoring. Private media lesson upload is not yet enabled.
- `POST /api/edu-build/v1/staff/courses/:courseId/publish` and `/staff/lessons/:lessonId/publish` — quality-assurance publication gate.
- `POST /api/edu-build/v1/staff/courses/:courseId/assignments` — assigned lecturer assignment creation with due dates, attempts and moderation policy.
- `POST /api/edu-build/v1/staff/assignments/:assignmentId/publish` — quality-assurance assignment publication.
- `POST /api/edu-build/v1/staff/courses/:courseId/cohorts` and `/staff/cohorts/:cohortId/open` — cohort creation and opening after course publication.
- `POST /api/edu-build/v1/staff/cohorts/:cohortId/memberships` and `/memberships/:membershipId/activate` — invitation and activation only when the student's enrolment and programme match (programme managers, authorised lecturers and registrars by action).
- `GET /api/edu-build/v1/staff/assessments/submissions` — assigned lecturer/assessor/moderator submission queue.
- `POST /api/edu-build/v1/staff/assessments/:submissionId/mark` — assigned lecturer/assessor marking.
- `POST /api/edu-build/v1/staff/assessments/:submissionId/moderate` — assigned moderator or quality-assurance moderation.
- `POST /api/edu-build/v1/staff/assessments/:submissionId/release` — registrar/quality-assurance release after required moderation.

## Planned routes (not yet implemented)

- `GET /api/edu-build/v1/applications/:id/status` — applicant verifies ownership using a short-lived, high-entropy application access token; never expose records by sequential IDs.
- `POST /api/edu-build/v1/applications/:id/submit` — submit after required fields and document metadata pass validation.

- `GET /api/edu-build/v1/staff/students/:id` — role- and assignment-gated record access.

- Partner invitations, Registry/FORTRESS identity provisioning and acceptance workflow, organisation member activation/revocation UI and notification delivery — planned. The student-number issuance and accepted-application conversion endpoint is now implemented in source. The current API and data layer now provide partner-scoped dashboard, placement, site proposal and member-list routes; no partner invitation or external identity can be activated until the native identity and notification adapters are connected.

## Identity and authorization contract

1. Registry issues short-lived ES256-signed sessions with `iss`, `aud`, `sub`, `tenant_id`, `sid`, `iat`, `nbf` (when used) and `exp`.
2. The verifier checks the signature against a trusted internal JWKS source and enforces issuer, audience, issue/expiry times and a maximum token lifetime.
3. FORTRESS revocation state is mandatory. If it cannot be checked, the request fails closed.
4. Role claims in tokens are ignored. The verifier returns only identity subject, tenant, session ID and expiry.
5. The institution directory resolves `sub` to an active `edu_build.users` row; the role comes from that row.
6. The API applies explicit least-privilege role permissions and self/assignment checks.

The actual Registry issuer, JWKS source and FORTRESS revocation adapter must be connected before any protected route is enabled.

## PostgreSQL adapter contract

The adapter opens a transaction per operation, then sets `app.tenant_id` and `app.user_id` using parameterised transaction-local `set_config` calls. All SQL is parameterised. The database role is server-only and never exposed to browsers. Public catalogue SQL returns only published rows with publication evidence; regulated offerings additionally require verified programme approval. Internal evidence object keys are never returned.

## Private document contract

- The object bucket must be provisioned as private by IZAKHONO PROVISIONER; the adapter refuses to start without the private-bucket assertion.
- Object storage uses the native S3 SigV4 protocol against IZAKHONO MinIO, with server-side encryption requested and HTTPS required outside loopback development.
- Uploads accept PDF/JPEG/PNG only, check file signatures and a 10 MB maximum, and require a clean malware scan.
- The application must belong to the authenticated applicant/student and have a recorded privacy notice acknowledgement.
- Document metadata and audit events are committed together in the tenant transaction. If metadata persistence fails after upload, the object is deleted; storage reconciliation must still handle exceptional orphan cleanup.
- Private reads require self-ownership or assigned admissions-staff authority and produce a signed URL limited to five minutes. Permanent/public object URLs are never stored or returned.

The MinIO credentials, private-bucket policy and malware scanner remain injected infrastructure dependencies and are not connected in this source-only branch.

## Student finance, support and workplace controls

The student-services migrations define invoice/line-item records, iKhokha-only payment attempts, payment allocations, append-only finance events, student support cases/messages and approved workplace placements/logbooks. Migration 004 adds partner memberships, hashed one-time invitation records, partner sites, institution-only site approval and partner role/site constraints. Migration 007 adds Registry-verified invitation claim, invited identity state, one-time invitation rules and institutional activation controls. Invitation email delivery and Registry/FORTRESS profile/JWKS/revocation adapters must be injected; routes fail closed when unavailable. Source-level iK Pay HMAC signing, callback verification and provider-status/amount confirmation live in src/ikhokha.mjs. Student-owned payment orchestration and the transactional finance PostgreSQL repository are in src/finance.mjs and src/finance-postgres.mjs, composed by src/finance-services.mjs. Support case services and PostgreSQL operations are in src/support.mjs and src/support-postgres.mjs; student/staff message visibility is enforced server-side. Workplace placement/logbook services and PostgreSQL operations are in src/workplace.mjs and src/workplace-postgres.mjs; mentor assignment is checked before verification, and raw private evidence keys are not returned. These route handlers and adapters are source-level only: runtime service injection, merchant credentials, production database permissions, the production MinIO bucket, malware scanner and private workplace evidence upload/signed-read services now have source-level adapters and browser routes; runtime credentials, scanner injection and end-to-end production binding remain outstanding. Routes return an unavailable response until their services are injected. Application credentials are runtime-injected secrets; they must never be committed to source or exposed to browser clients. A verified callback alone is not sufficient: independently query iKhokha and compare payment-link ID, external transaction ID and exact amount against the pending institutional record. Browser redirects and client-supplied statuses never settle an invoice. Student support responses filter staff-only messages; staff-only history requires explicit case assignment. Workplace mentors must be assigned to the placement before reviewing submitted evidence. Partner portal queries derive organisation scope from active `workplace_partner_memberships`; partner administrators manage members, coordinators oversee organisation placements, and mentors see only placements assigned to them. Partner sites remain proposed until an authorised institutional reviewer approves them.

## Required API behavior

- Validate request bodies against versioned schemas; reject unknown privileged fields.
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
