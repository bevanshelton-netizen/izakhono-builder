# EDU-BUILD Digital Campus — foundation

This is the institution-specific online campus for **EDU-BUILD INSTITUTE SHELTON CAMPUSES**, a separate institution powered by IZAKHONO Infrastructure. EDU-BUILD's student records remain separate from IZAKHONO learner/customer records and from ECD360.

## Public website preview

`web/` contains a mobile-first, static institutional website preview. It is deliberately non-transactional:
- no admissions or student account form is represented as live;
- no personal documents, identity information or payments are collected;
- the programme directory starts empty and displays only records that pass the publication evidence gate and, where applicable, the programme-specific regulatory approval gate;
- enquiries open the institution's published contact email;
- `web/privacy.html` explains the preview boundary and is not presented as the final legal privacy notice.

The existing IZAKHONO Learning application is a separate product and is not reused as the EDU-BUILD institutional front door. EDU-BUILD must retain its own brand, institutional data and approval evidence.

## Application software modules

- `migrations/002_learning_classroom.sql`: online classroom schema for courses, modules, lessons, class cohorts, enrolment membership, lesson progress, assignments, rubric criteria/marks, assessment submissions, moderation evidence and course announcements. Database triggers gate course/lesson/assignment/cohort publication, verify programme/enrolment consistency, require active cohort membership for learning/assessment activity, enforce score/moderation rules and keep moderation events append-only.
- `migrations/003_student_services.sql`: student invoices and line items, idempotent iKhokha payment attempts and allocations, append-only finance events, support cases/messages, approved workplace partners, placements and supervised logbook entries.
- `migrations/004_workplace_partner_portal.sql`: partner organisation memberships, hashed invitation records, partner sites, site approval controls and partner-role constraints. Partner identities remain EDU-BUILD institutional accounts and cannot self-activate or self-approve sites.
- `migrations/005_admissions_conversion.sql`: tenant/year student-number counters, unique application-to-student conversion records, idempotency constraints and immutable conversion history.
- `migrations/006_learning_media_attachments.sql`: private lesson-media and assessment-attachment metadata, tenant isolation, checksum/type/size constraints, assigned-course uploader checks and submission-window/ownership guards.
- `migrations/007_partner_invitation_lifecycle.sql`: one-time Registry-verified partner invitation claims, invited identity state, institutional activation and partner-admin privilege boundaries.
- `migrations/008_admissions_intake_idempotency.sql`: tenant/year application-number counters, hashed public-intake and admissions-decision idempotency ledgers, tenant RLS and unique-key constraints. It applies tenant RLS, constrains the payment provider to iKhokha, requires payment attempts to begin unsettled and follow controlled state transitions, and prevents issued invoice lines or finance/support event history from being rewritten. Invoice paid/part-paid status must agree with the settled allocation ledger.
- `src/registry-fortress.mjs`: ES256 session verification using an injected trusted Registry JWKS provider, strict issuer/audience/time checks and mandatory FORTRESS revocation check. Role claims in tokens are ignored.
- `src/identity.mjs`: resolves the verified subject against EDU-BUILD's own user directory; institutional role and account status come from EDU-BUILD PostgreSQL, not from browser input or token role claims. Provides least-privilege permission and self/assignment checks.
- `src/postgres.mjs`: transaction-scoped PostgreSQL adapter with applicant document repository and student dashboard/enrolment/course-content/assignment/result read models, monotonic lesson-progress writes and transactional idempotent text-assessment submissions. Begins a transaction, sets `app.tenant_id` and `app.user_id` using parameterised transaction-local `set_config`, and always commits/rolls back/releases the connection. Includes institutional user lookup, applicant-owned application lookup, private document metadata/audit operations and a public catalogue query that enforces both publication and regulatory approval gates.
- `src/minio-private-store.mjs`: native-fetch S3 SigV4 connector for IZAKHONO-owned MinIO, private-bucket provisioning assertion, HTTPS-only credentials (except loopback development), server-side encryption request, checksum validation, short-lived signed reads and private deletion.
- `src/private-documents.mjs`: PDF/JPEG/PNG signature validation, 10 MB limit, mandatory malware scanning, application ownership/privacy acknowledgement checks, private object storage, transactional metadata/audit writes, orphan cleanup and short-lived private reads for the applicant or assigned admissions staff.
- `src/ikhokha.mjs`: native-fetch iK Pay API connector with HMAC request signing, HTTPS-only checkout URLs, signed callback verification and independent provider status/amount confirmation before a payment can be treated as successful. Credentials are injected at runtime and never stored in source.
- `src/finance.mjs`: student-owned exact-balance payment intent creation, idempotency reservation, checkout reuse and server-to-server callback processing. A successful callback is not settled until the iKhokha status API confirms the matching payment-link ID and exact amount; repository settlement must atomically allocate funds, update the invoice and append the finance event.
- `src/support.mjs` / `src/support-postgres.mjs` and `src/workplace.mjs` / `src/workplace-postgres.mjs`: tenant-scoped student support cases, staff assignment and messaging, supervised placements, student logbooks and assigned-mentor verification.
- `src/partner-portal.mjs`, `src/partner-portal-postgres.mjs` and `src/partner-portal-services.mjs`: partner-scoped dashboard, placements, site register and member-list operations, one-time invitations, Registry/FORTRESS identity claim and institutional membership activation and scoped membership revocation. Organisation scope is derived from active membership; partner administrators, coordinators and mentors receive separate permissions. Revoking the last active partner membership suspends the partner identity. Email delivery, Registry verified-profile lookup and service-actor configuration must be injected; missing adapters fail closed.
- `src/admissions-conversion.mjs`, `src/admissions-conversion-postgres.mjs` and `src/admissions-conversion-services.mjs`: atomic, idempotent conversion of accepted applications into student and pending-enrolment records, with institution-issued `EBI-YYYY-NNNNNN` student numbers and programme approval checks.
- `src/learning-media.mjs`, `src/learning-media-postgres.mjs` and `src/learning-media-services.mjs`: scanned private assessment attachments and lesson media with signature validation, tenant-specific opaque object keys, ownership/role checks, signed private reads and orphan cleanup after metadata failures.
- `src/workplace-documents.mjs`: scanned private workplace evidence upload, single-attachment controls, short-lived student/assigned-mentor reads and audit events. Student and mentor workspaces expose these controls without accepting object keys or public URLs from the browser.
- `HOST-ROUTE-CONTRACT.md`: owned HOST/EDGE/FORTRESS routing, security headers, session, cache and production release gates.
- `src/admissions-intake.mjs`, `src/admissions-intake-postgres.mjs` and `src/admissions-intake-services.mjs`: public application intake with privacy acknowledgement, tenant/year application numbers, hashed idempotency keys, transactional replay protection and authorised admissions decisions.
- `src/rate-limit-services.mjs`: fail-closed public admissions rate limiting through the IZAKHONO EDGE adapter.
- `src/private-document-services.mjs`, `src/finance-services.mjs`, `src/support-services.mjs` and `src/workplace-services.mjs`: composition of private document, iKhokha finance, student support and workplace repositories with their domain services.
- `src/campus-runtime.mjs`: central EDU-BUILD runtime composition; it refuses to start unless the IZAKHONO PostgreSQL, Registry/FORTRESS, private storage, malware scanner, iKhokha, notification, verified-profile, EDGE rate-limit and institutional system-actor adapters are present.
- `src/http.mjs`: framework-neutral API router for health, public catalogue/detail, authenticated identity, staff admissions listing/decisions, guarded course authoring, rubric criteria authoring and retrieval, rubric-based assessment marking, moderation/result release, private document upload/read routes and public admissions intake.
- `tests/`: Node built-in tests for preview publication, identity, ES256/FORTRESS verification, PostgreSQL transaction scoping, API authorization, MinIO signing, private document access, iKhokha signatures, finance orchestration and finance PostgreSQL transaction sequencing. SQL contract suites verify core tenant isolation, academic publication/assessment controls and student finance/support/workplace invariants.

These are source-level modules with injected service boundaries. The production Registry JWKS fetcher, FORTRESS revocation connector, PostgreSQL pool, MinIO credentials/private-bucket provisioning, malware scanner, EDGE rate-limit adapter, notification delivery and verified Registry profile directory still need to be connected to verified IZAKHONO-owned services. The API is not live.

## First delivery slice

1. Secure institutional identity and role mapping through IZAKHONO Registry/FORTRESS.
2. Public programme catalogue with explicit qualification/accreditation status.
3. Online admissions, supporting-document metadata and application tracking.
4. Student registry and institution-issued student numbers.
5. Student dashboard read model.
6. Append-only institutional audit events.

Student finance, support and workplace learning now have database foundations and source-level transactional service adapters. The admissions conversion service issues institutional student numbers only after acceptance, identity, privacy and programme-publication checks. The student campus includes support case creation/conversation and workplace placement/logbook panels; the staff workspace includes advisor case queues and mentor logbook review/verification. The employer partner portal now has source-level API, database and browser foundations for dashboard, placement oversight, partner sites and member visibility. Partner invitation delivery, Registry/FORTRESS partner identity provisioning and acceptance, and production private-storage/scanner runtime binding, iKhokha webhook binding and end-to-end runtime service composition remain outstanding. The classroom/assessment schema, student dashboard, course access, lesson-progress writes, assignments and released-result reads are implemented in repository/API source. Staff browser workspaces now support course, module, lesson, assignment and cohort authoring; lecturer/assessor submission queues; criterion-level rubric authoring while assignments are drafts or in review; transactional criterion marks whose sum is checked against the overall score; moderation evidence and controlled result release. Rubric criteria and marks are tenant-scoped and written in the same PostgreSQL transaction as the assessment mark. Private attachment viewing still depends on the production private-media service bindings.

## Infrastructure contract

- **THOR / Native Builder:** application generation, owner previews, reviewed release artifacts.
- **HOST / owned runtime:** serves the campus API and web application once an authorised runtime is available.
- **IZAKHONO PostgreSQL:** authoritative EDU-BUILD domain records.
- **Registry + FORTRESS:** session verification, revocation, institutional roles, tenant resolution and policy enforcement.
- **EDGE:** API ingress and routing.
- **FABRIC:** event/workflow integration between admissions, registry, classroom, finance and support.
- **GUARDIAN:** health, security and operational monitoring.
- **PROVISIONER:** controlled tenant/database/object-store provisioning.
- **Private object storage:** application documents and learning assets; the database stores object keys and checksums, never public document URLs.

No external database, identity provider, hosting platform or builder is required by this design.

## Database migration

`migrations/001_core.sql` is a PostgreSQL migration draft. It is deliberately not applied automatically. The PostgreSQL adapter assumes the request authentication layer sets transaction-local `app.tenant_id` and `app.user_id` only after Registry/FORTRESS has verified the session and membership. Never take either value from request JSON, query parameters or browser storage.

For every request:
1. Verify the ES256 session signature, issuer, audience, time claims and FORTRESS revocation status.
2. Resolve the active EDU-BUILD membership and role from the institutional user table.
3. Begin a database transaction.
4. Set transaction-local tenant/user context with parameterised `set_config` calls.
5. Execute parameterised queries.
6. Commit or roll back.

The migration enables and forces row-level security on every tenant-owned table. A connection that omits the verified tenant context sees no tenant rows. Audit events reject updates and deletes. The database role used by the application must remain private to the trusted service tier; it must never be exposed to browsers or public clients. The runtime must resolve membership from a verified Registry/FORTRESS session on every request.

## Accreditation and publication safety

Publication verification and regulatory approval are separate gates. Every public listing requires a recorded publication evidence object, an authorised verifier and a verification timestamp. Formal qualifications, occupational qualifications and skills programmes additionally require current programme-specific approval evidence. Short courses and exam-preparation offerings may use `not_applicable` for formal accreditation where that is accurate, but they still require publication review. Institution registration, programme approval, delivery mode and assessment-centre authority remain distinct evidence items. Never infer approval from a provider relationship or from a programme title.

## Student privacy

- Store document object keys, not public URLs.
- Do not expose application documents to lecturers or workplace mentors by default.
- Student-facing reads must be scoped to the authenticated student.
- Staff access must be scoped by explicit role and assignment.
- Keep audit records append-only.
- Do not place sensitive personal information in application logs.
- Retention, POPIA notices, consent and deletion/archival policies must be approved before production.

## Status

The public website is a static preview; its catalogue feed is not yet connected to the institutional database. Identity, authorization, PostgreSQL, private MinIO, document service, finance, support, workplace and API modules are source-level adapters with tests. Student and staff service interfaces are implemented as guarded browser workspaces and remain dependent on production API/runtime bindings. The core, online classroom, student-services, workplace-partner, admissions-conversion and learning-media migrations are source artefacts; disposable PostgreSQL CI validates them, but no IZAKHONO production migration or service binding has been applied. Nothing here is merged, migrated, runtime-connected or deployed. Production readiness still requires an actual Registry issuer/JWKS and FORTRESS revocation adapter, PostgreSQL pool configuration, provisioned private MinIO bucket and credentials, malware scanner, audited admissions service, backup/restore evidence, approved privacy documentation, full API/security tests and an authorised IZAKHONO runtime.
