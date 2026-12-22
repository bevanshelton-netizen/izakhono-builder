# Young Entrepreneurs schema review and migration gate

Review scope: `0001_young_entrepreneurs.sql` on this branch. This is a source review, not a database execution or independent security certification.

## Findings to resolve before migration

### 1. Cross-programme relationships are not constrained in the database

Several foreign keys validate that a referenced row exists, but do not prove that both rows belong to the same programme:

- `guardian_links.learner_id` and `guardian_membership_id`
- `cohort_staff.cohort_id` and `adult_membership_id`
- `enrolments.learner_id` and `cohort_id`
- `lesson_completions.learner_id` and lesson/enrolment scope
- `projects.learner_id`
- `audit_events.actor_membership_id` and `learner_id`

A trusted service must enforce these relationships today. Before production, add composite candidate keys and composite foreign keys carrying `programme_id` (or an equivalent tenant key) so invalid cross-programme links are rejected by PostgreSQL as well.

### 2. Row-level security and database grants are absent

The initial migration creates tables but does not enable or force RLS, create policies, or define application roles/grants. It must not be applied to a database that is reachable by browser clients. Design policies around a transaction-local programme/actor context set only by a trusted server after FORTRESS session introspection and membership checks. Do not treat a client-supplied `SET app.programme_id` value as proof of authorisation. Revoke unintended schema/table access and verify the real application role is not superuser or BYPASSRLS.

### 3. Consent history needs explicit state semantics

The current unique key includes `recorded_at`, so it intentionally permits multiple decisions for one learner, guardian, purpose and policy version. That is useful for history but does not identify the current effective decision. Implement a transaction-safe current-consent query or a separate current-state table, retain immutable decision history, and ensure withdrawal immediately blocks new processing for that purpose. Media publication remains a separate optional purpose.

### 4. Audit immutability is not enforced by the table definition

The table name and application convention do not make audit rows append-only. Production grants must deny UPDATE/DELETE to application roles; consider a narrowly scoped insert function/role and verify the effective privileges. Audit actor, programme and learner relationships must be checked together.

### 5. Points ledger adjustment semantics need definition

The current constraint only permits 0–100 positive entries. Define whether corrections are represented by a separate compensating event or whether signed adjustments are required. Keep the ledger append-only and award only from trusted server transactions with unique source-event/idempotency keys.

### 6. Lesson version integrity and seed content are incomplete

The completion row stores `lesson_version`, but no constraint ties it to the referenced lesson version. Define whether completion is against a published immutable lesson version, and enforce it in the transaction. Module rows and the 96 age-band lesson targets are not seeded by this migration; curriculum content publication is a separate reviewed content import.

### 7. Age band and birth date consistency is not enforced

The migration checks that a supplied birth date is not in the future, but it does not validate that the selected age band matches the learner's age on the relevant enrolment date. Define the age calculation/reference date and validate server-side; avoid collecting birth dates when an age band is sufficient.

## Required acceptance tests

- Cross-programme guardian, staff, cohort, enrolment, learner, completion, project and audit references are rejected.
- An unscoped database session sees no programme data.
- Programme A cannot read, insert, update, or delete Programme B data, including through joins and reporting queries.
- The real application role is neither superuser nor BYPASSRLS; RLS is forced on every programme-owned table.
- Application role cannot update/delete audit or points ledger history.
- A revoked guardian link or withdrawn purpose-specific consent blocks access immediately.
- Duplicate completion/reward requests, including concurrent retries, produce one completion and one award.
- An unavailable FORTRESS identity service fails closed.
- Backup restoration and migration rollback are exercised on a disposable environment.

## Release decision

**NO-GO for applying this migration to production at this revision.** The migration is useful as an initial data-model draft, but the findings above must be resolved and tested against the actual IZAKHONO PostgreSQL service and trusted server execution path first.

This review does not assert that NODE01, PostgreSQL, FORTRESS bindings, or any deployment endpoint are currently operational. Those are separate infrastructure verification gates.
