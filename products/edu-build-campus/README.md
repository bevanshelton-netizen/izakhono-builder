# EDU-BUILD Digital Campus — foundation

This product is the institution-specific online campus for **EDU-BUILD INSTITUTE SHELTON CAMPUSES**. It is a separate institutional product powered by IZAKHONO Infrastructure. It does not merge EDU-BUILD student records with IZAKHONO's own learner/customer records or with ECD360.

## First delivery slice

1. Secure institutional identity and role mapping through IZAKHONO Registry/FORTRESS.
2. Public programme catalogue with explicit qualification/accreditation status.
3. Online admissions, supporting-document metadata and application tracking.
4. Student registry and institution-issued student numbers.
5. Student dashboard read model.
6. Append-only institutional audit events.

Classroom delivery, assessments, finance, student support, workplace placements, library, AI tutoring and management reporting are subsequent modules using the same identity, tenant, audit and data contracts.

## Infrastructure contract

- **THOR / Native Builder:** application generation, owner previews, reviewed release artifacts.
- **HOST / owned runtime:** serves the campus API and web application once an authorised runtime is available.
- **IZAKHONO PostgreSQL:** authoritative EDU-BUILD domain records.
- **Registry + FORTRESS:** authentication, institutional roles, tenant resolution and policy enforcement.
- **EDGE:** API ingress and routing.
- **FABRIC:** event/workflow integration between admissions, registry, classroom, finance and support.
- **GUARDIAN:** health, security and operational monitoring.
- **PROVISIONER:** controlled tenant/database/object-store provisioning.
- **Private object storage:** application documents and learning assets; the database stores object keys and checksums, never public document URLs.

No external database, identity provider, hosting platform or builder is required by this design.

## Database migration

`migrations/001_core.sql` is a PostgreSQL migration draft. It is deliberately not applied automatically. It assumes the request authentication layer sets transaction-local `app.tenant_id` and `app.user_id` only after Registry/FORTRESS has verified the session and membership. Never take either value from request JSON, query parameters or browser storage.

For every request:
1. Authenticate with Registry/FORTRESS.
2. Resolve the active EDU-BUILD membership server-side.
3. Begin a database transaction.
4. Set `SET LOCAL app.tenant_id = '<verified UUID>'` and `SET LOCAL app.user_id = '<verified UUID>'`.
5. Execute parameterised queries.
6. Commit or roll back.

The migration enables and forces row-level security on every tenant-owned table. A connection that omits the verified tenant context sees no tenant rows. Audit events reject updates and deletes.

## Accreditation and publication safety

Programme records distinguish short courses, occupational offerings and formal qualifications. A programme cannot be publicly published as an accredited qualification unless its approval state is verified and its approval evidence is recorded. Pending, expired, suspended and withdrawn offerings must not be represented as currently accredited. A qualification's institution registration, programme approval, delivery mode and assessment-centre authority are separate evidence items.

## Student privacy

- Store document object keys, not public URLs.
- Do not expose application documents to lecturers or workplace mentors by default.
- Student-facing reads must be scoped to the authenticated student.
- Staff access must be scoped by explicit role and assignment.
- Keep audit records append-only.
- Do not place sensitive personal information in application logs.
- Retention, POPIA notices, consent and deletion/archival policies must be approved before production.

## Status

**Code artefact committed to a feature branch; not yet merged, migrated, runtime-connected, security-tested or deployed.** Production readiness requires database migration review, Registry/FORTRESS adapter integration, RLS integration tests, private object-store adapter, backup/restore evidence, application tests and an authorised IZAKHONO runtime.
