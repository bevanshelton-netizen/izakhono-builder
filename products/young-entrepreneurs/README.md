# IZAKHONO YOUNG ENTREPRENEURS — IZAKHONO infrastructure integration

Status: implementation specification and source migration prepared; no database migration or runtime deployment has been executed.

## Integration decision

- IZAKHONO FORTRESS remains the adult identity/session authority.
- The existing FORTRESS principal roles are platform-operator roles. Do not add learner/guardian roles to that global operator enum.
- Learners are programme records, not FORTRESS principals. Children do not receive platform credentials, public profiles, direct messaging, or public discoverability.
- Guardians, educators, facilitators and programme administrators are adult programme memberships linked to a FORTRESS principal through a server-side identity check.
- Programme records live in the IZAKHONO PostgreSQL data plane under the isolated `iye` schema. This is a target integration contract, not a claim that a PostgreSQL endpoint or runtime binding is currently available.
- EDGE is the ingress/control-plane boundary. FORTRESS identity must be checked server-side on every protected request. Never trust a role, tenant, learner ID, cohort ID, or points balance supplied by the browser.
- NODE01 is the intended primary software-defined execution environment. Recovery/scaling roles for NODE02–NODE04 are subject to infrastructure evidence and must not be assumed active.

## Migration

`migrations/0001_young_entrepreneurs.sql` defines programme, adult membership, learner, verified guardian link, versioned consent, module/lesson, cohort/staff, enrolment, completion, points ledger, private project and audit tables.

The migration intentionally does not create a second identity provider, store passwords, create child logins, or grant application roles. It is not safe to apply until the actual IZAKHONO PostgreSQL service, migration runner, service identity, tenant context and backup/restore process are verified.

## Required server request path

1. EDGE admits only a configured programme hostname/route and applies the approved WAF/rate policy.
2. Application service validates the FORTRESS access token and live session using the existing identity service binding. Fail closed if FORTRESS is unavailable.
3. Server resolves adult membership from the verified principal and requested programme. Browser-supplied role claims are ignored.
4. Guardian actions require a verified guardian link and current, purpose-specific consent.
5. Educator/facilitator access is limited to assigned cohorts and enrolled learners in those cohorts.
6. Every query is scoped by programme/tenant. No cross-tenant fallback.
7. Completion and points awards are server-authoritative, transactional and idempotent. Browser localStorage is never an authority.
8. Projects default to private; sharing is explicit, scoped and audited.
9. Consent withdrawal blocks future processing for the withdrawn purpose and starts the defined retention/deletion workflow.

## Release blockers

- Confirm the supported IZAKHONO PostgreSQL service and actual connection/migration contract.
- Confirm FORTRESS service-binding interface and adult-principal lifecycle; existing FORTRESS README states MFA, recovery, password reset and invitation workflows are not yet implemented.
- Implement server-side authorisation, tenant context and database row-level policies using the actual application database role. Do not deploy with owner/bypass-RLS credentials.
- Add immutable/append-only audit enforcement and restricted database grants.
- Add age/guardian verification workflow, consent withdrawal, retention schedule, incident handling and POPIA review.
- Add tests for cross-tenant and cross-cohort denial, unverified guardian denial, expired/revoked sessions, duplicate completion/reward, tampered browser state, private-project defaults and restore.
- Reconcile the existing V5 HTML prototype and preserve its curriculum/learning content; replace browser-only persistence incrementally.

## Pilot scope

Keep the previously designed supervised pilot: age bands 9–12 and 13–15, modules M01 and M02 initially, named facilitator, partner approval, guardian consent and documented safeguarding route. Do not expose public registration, payments by minors, chat, public portfolios or unsupervised customer contact.

## Evidence vocabulary

- SOURCE_PREPARED: files exist in source control.
- REVIEW_REQUIRED: human/technical review still needed.
- MIGRATION_NOT_APPLIED: no database change has been made.
- RUNTIME_NOT_VERIFIED: no authenticated live runtime test exists.
- DEPLOYMENT_NOT_CLAIMED: no public launch claim is permitted.
