# IZAKHONO DEBT OS — API and workflow contract

This contract defines intended server-side behaviour. It is not a deployed API. Browser clients must never receive database credentials, provider secrets or unrestricted account search.

## Identity and tenancy
- Authenticate every private route.
- Resolve the user's organisation membership server-side; never trust an organisation ID supplied by the browser as authority.
- Enforce role-based access and organisation-level isolation on every read, write, export and document download. Resolve organisation membership from the authenticated server-side session; ignore tenant IDs supplied as authority by the browser.\n- Tenant staff identities must belong to exactly one creditor organisation in the initial model. Platform-level operators are deliberately not tenant users and must use a separately controlled platform identity and audited support workflow; do not create null-tenant staff accounts.\n- Require MFA and an active account for every private DEBT OS route. The tested policy matrix is in `src/access-policy.ts`; API handlers must enforce it server-side, not rely on hidden UI controls.
- Require MFA for staff roles with access to debtor records, exports, payment reconciliation or compliance overrides.
- Audit privileged actions, exports, failed access attempts and workflow overrides.

## Account lifecycle
- Invitation creation is restricted by role and binds the account to the organisation resolved from the authenticated server session. The invitation subject ID must be allocated by the trusted identity service; never accept it or a tenant ID from browser request data.
- New accounts remain `invited`. Activation requires a verified, unexpired, single-use invitation token, verified email, successful MFA enrolment and a matching identity-provider subject. The pure policy in `src/account-lifecycle.ts` checks the transition; token generation, hashing, expiry, delivery, rate limits and identity proof belong to the trusted runtime.
- Supervisors and compliance officers may suspend accounts with a recorded reason. Reinstatement requires a completed access review. Only a compliance officer may close an account. All transitions require a unique audit event and must be persisted atomically with the account change.
- The API must derive the actor from the authenticated session, apply `src/access-policy.ts`, and reject client-supplied actor, tenant, role or account ownership fields. This policy module is not an identity provider or a deployed authentication service.

## Mandate workflow
- Creditor administrators submit signed mandates with verified creditor identity, defined scope, effective dates and completed legal review.
- A compliance officer approves or rejects a submitted mandate. The submitter cannot approve their own mandate; approval requires a distinct reviewer and MFA.
- Approved mandates can be revoked or marked expired only through the compliance workflow, with a recorded reason where applicable and an immutable audit event.
- Mandate approval alone does not authorise collections. The collection gate independently checks current registration status, mandate validity/scope, account evidence, prescription review, holds and actor authority for every proposed action.
- The pure transition rules and tests are in `src/mandate-workflow.ts` and `src/mandate-workflow.test.ts`. Signed-document authenticity, storage integrity, database transactions and audit persistence must be enforced by the trusted runtime.

## Creditor onboarding and account import
- The onboarding state machine is implemented in `src/creditor-onboarding.ts`: a creditor administrator submits, compliance independently approves setup, and a compliance officer activates only after registration requirements, applicable registration evidence and legal review are verified. Rejection and suspension require a reason and audit event.
- This is a workflow policy, not a substitute for direct CFDC verification or legal advice. If registration is not applicable, the compliance record must contain the documented legal basis for that determination; the current strict gate requires verified review evidence before activation.
- Onboarding creates a `pending` creditor organisation only. Verify legal identity, company status, authorised representatives, bank/payment instructions and required CFDC registration evidence through documented human checks before an organisation can become active. Do not infer collection authority from CIPC registration or an onboarding submission.
- A creditor account import is a staging operation. The server validates file type/size, malware scans it, parses it using a strict schema, rejects formula-leading spreadsheet cells on export, and minimises personal information before invoking `src/account-import-validation.ts`.
- The import validator requires an opaque debtor reference token, creditor account reference, original creditor, ISO currency code, positive integer minor-unit balance, balance-as-of date and secure evidence reference. It flags duplicates and row-level errors. It does not create accounts, open cases, calculate prescription or activate collection.
- Accepted rows remain in a quarantined staging batch until an authorised creditor confirms the import and a separate reviewer verifies source evidence, ownership, balance and mandate scope. Rejected rows are retained only as needed for correction under the approved retention schedule.
- Do not import national identity numbers, bank credentials, card details or unstructured sensitive notes into the MVP. Any later need for additional personal information requires a documented necessity/lawful-basis assessment and access/retention controls.


## Staged case review queue
- Creditor administrators submit staged accounts for review; compliance officers or supervisors independently approve, reject or place a case on hold.
- Approval requires complete source evidence, an approved creditor mandate, reconciled balance, explicit reviewed-clear prescription status and verified debtor identity. Missing evidence fails closed.
- The submitter cannot approve their own case. Every transition requires an active MFA-enrolled actor, exact tenant match, event ID and valid timestamp; the runtime must persist the returned audit event atomically.
- Approval is only `approved_for_eligibility_check`. It is not permission to contact a debtor, issue a demand, charge a fee, make a legal referral, post a ledger entry or process a payment. The separate collection gate must still be evaluated for each proposed action.
- The policy and test suite are `src/case-review.ts` and `src/case-review.test.ts`. These are pure rules, not a deployed queue or API implementation.

## Proposed endpoints
- `POST /api/creditors/onboarding` — create a pending creditor organisation; no collection authority implied.
- `POST /api/mandates` — upload mandate metadata/document; default status pending.
- `POST /api/accounts/import/validate` — validate a synthetic or authorised creditor file; return row-level errors, do not activate cases.
- `POST /api/accounts/:id/submit-review` — submit an account for human review.
- `POST /api/cases/:id/decision` — record reviewer decision and evidence; enforce mandatory gates.
- `POST /api/cases/:id/contact-hold` — place a hard contact hold.
- `POST /api/disputes` — open dispute and place relevant case on hold.
- `POST /api/payment-receipts/import` — import provider settlement references for reconciliation; never accept card data.
- `POST /api/payment-receipts/:id/reconcile` — reconcile to an authorised ledger entry with dual-control approval for exceptions.
- `GET /api/creditors/:id/reports` — creditor-scoped operational reports.
- `GET /api/debtor-portal/accounts/:token/statement` — return a statement only after a separate identity-verification flow succeeds.

## Mandatory server-side collection gate
Before any contact, demand, arrangement, fee, legal referral or collection action, verify:
1. Organisation active and relevant registration/authorisation checks passed.
2. Mandate approved, in force and within scope.
3. Account evidence complete and balance reconciled.
4. Prescription review explicitly completed by an authorised reviewer.
5. No unresolved dispute, wrong-party, deceased-estate, insolvency, vulnerability or contact-hold flag.
6. Contact template/channel/time window approved.
7. Actor has the required role and case assignment.
8. Action and its evidence are written to the audit log.

Any missing, stale or conflicting input blocks the action. No automatic legal conclusion or automated prescription calculation may release a case.

## Debtor self-service design
The future DEBT CARE portal should allow a verified debtor to:
- request a copy of a statement;
- raise an account query or dispute;
- request a payment arrangement or settlement discussion;
- submit proof of payment through a secure channel;
- update contact details with verification.

It must not disclose an account based on a guessable account number, ID number, email address or URL token alone. Do not put personal data in URLs or logs. A request does not itself admit liability or waive any rights.

## Payments
Use a contracted provider's hosted payment page or tokenised flow only after legal and commercial approval. Store provider transaction references, amount, currency and reconciliation status; never store PAN, CVV, online-banking credentials or card tokens unless an approved provider integration explicitly requires a safely scoped token.

## Development acceptance checklist
- [x] Pure unit tests for role permissions and tenant isolation (`access-policy.test.ts`).\n- [ ] API integration tests proving database RLS and composite tenant foreign keys block cross-tenant reads/writes.
- [ ] Integration tests for mandate expiry/revocation and approval gates.
- [ ] Tests proving disputed and uncertain-prescription accounts cannot enter contact workflow.
- [ ] Tests for ledger immutability, reversals and reconciliation exceptions.
- [ ] Security tests for IDOR, CSRF, XSS, upload malware, rate limiting and session expiry.
- [ ] Backup/restore and audit integrity verification.
- [ ] Legal/compliance and creditor sign-off before production activation.

## Creditor operational reporting
- The initial report contract is implemented as a pure aggregate policy in `src/creditor-reporting.ts`; it is not a deployed reporting endpoint.
- Only active, MFA-enrolled `creditor_admin`, `creditor_viewer` and tenant-scoped `auditor` actors may request a report. The authenticated server session supplies the actor and organisation; client-supplied tenant identifiers are never authoritative.
- The report builder independently filters rows to the actor's exact organisation and requested inclusive ISO date window. Invalid periods, malformed currency/amount data and missing audit metadata fail closed.
- Output is limited to case counts, status counts and outstanding/paid minor-unit aggregates by currency. Do not add debtor names, identity numbers, contact details, free-text notes or document contents to this report contract.
- The runtime must execute a tenant-scoped database query, enforce RLS, validate the session and permissions, write the report audit event durably, and apply export controls/rate limits. Unit tests do not prove database RLS or API security.
- Tests: `src/creditor-reporting.test.ts`.

## Creditor dashboard contract
- `src/creditor-dashboard.ts` maps an already-authorised aggregate report into presentation metrics: total cases, open cases, settled cases, outstanding balances and recorded payments by currency.
- It accepts only the report object returned by the reporting policy; the server must still authenticate the request, derive the tenant from session membership, run the tenant-scoped query under database RLS and persist the audit event before returning data.
- Dashboard payloads contain no debtor identity, contact details, account-level rows, document references or free-text notes. Do not add drill-down links that reveal account records without a separate authorised endpoint and audit event.
- The dashboard view model is not a browser API, database query or live dashboard. Integration must validate report provenance, tenant ownership, date range, response caching and export permissions at the server boundary.
- Tests: `src/creditor-dashboard.test.ts`.


## Creditor reporting API orchestration
- `src/creditor-reporting-api.ts` defines the server-handler boundary for `GET /api/creditors/reports`. The browser supplies only `from` and `to`; user identity, role and creditor organisation are derived from the authenticated server session.
- The handler rejects missing sessions, inactive users, missing MFA and roles outside `creditor_admin`, `creditor_viewer` and `auditor` before querying data. It validates the ISO date window before database access.
- The repository adapter receives the organisation ID exclusively from the resolved session, together with the date window. The concrete adapter must use parameterised queries and enforce database RLS; the policy contract does not itself implement SQL or RLS.
- The report is returned only after the audit writer confirms durable persistence. Query errors, invalid data and audit failures fail closed; an audit failure never returns dashboard data.
- Tests in `src/creditor-reporting-api.test.ts` verify session rejection, role/MFA gates, tenant-scoped query arguments, date validation before query and audit-before-response ordering.
- This module remains framework-neutral orchestration code. It is not a deployed route, authentication provider, database adapter or production dashboard.


## PostgreSQL tenant isolation hardening
- The initial schema now enables and forces row-level security on creditor-scoped tables, so ordinary table-owner access is subject to the declared tenant policies.
- Production application credentials must be non-superuser, must not have `BYPASSRLS`, must not own protected tables, and must not expose database credentials or arbitrary SQL to browser clients.
- The policy context `app.tenant_id` is a trusted-runtime transaction setting, not an authentication mechanism. The API must derive it from verified server-side membership on every transaction, use parameterised SQL, prevent SQL injection, and never accept a client-supplied tenant setting.
- `database/tests/002_rls_tenant_isolation.sql` is a disposable-database smoke test for tenant read isolation and cross-tenant insert rejection. Run it only after the baseline schema, using the intended non-superuser/non-BYPASSRLS test role. It rolls back fixtures.
- This test has been added as a test artifact; it has not been executed against a PostgreSQL instance in this workflow. Composite tenant foreign keys and full CRUD/RLS integration tests remain release gates.


## Durable workflow history
- `database/002_workflow_history.sql` adds creditor onboarding state and append-only onboarding, mandate and case-review event tables.
- Every event is creditor-tenant scoped and references an actor from the same organisation. Mandate and case-review events reference their subject with composite tenant keys.
- The event tables have forced row-level security and mutation-blocking triggers. Corrections are represented by subsequent events, not edits or deletion.
- The migration depends on `001_initial_schema.sql` and is included in the PostgreSQL CI integration job.
- Application services must update the current-state row and insert the corresponding event in one database transaction. The database tables alone do not provide that transaction orchestration; a trusted server repository adapter and integration tests are still required.


## Transaction-safe workflow persistence contract
- `src/transactional-workflow.ts` defines the server-side unit-of-work boundary for policy-approved state transitions. It checks the current status, applies a compare-and-set transition, and appends the corresponding immutable event in one transaction.
- Repeated submissions with the same event ID and identical event payload are treated as idempotent replays. Reuse of an event ID with a different payload is rejected.
- A stale expected status is rejected to prevent concurrent reviewers overwriting each other's decisions. The repository must lock the subject row or use an equivalent serializable/optimistic concurrency strategy.
- The concrete adapter must implement `WorkflowTransactionRunner.run` with a real database transaction and rollback every state write if event persistence fails. It must set the verified tenant context inside that transaction, parameterise all SQL, and use the restricted runtime database role described above.
- The policy decision must be computed from the freshly locked state inside the same transaction boundary or revalidated against that state immediately before persistence. Never trust a browser-supplied next status, actor, tenant or audit payload.
- The current module is a framework-neutral contract with an in-memory transactional test double. It is not a PostgreSQL adapter or deployed endpoint. Production acceptance still requires real PostgreSQL integration tests for rollback, idempotency under concurrent requests, row locks, tenant isolation and immutable history.


## Secure document access policy
- `src/document-access-policy.ts` fails closed unless the actor is active, MFA-enrolled and belongs to the document's creditor organisation.
- Only approved PDF, JPEG and PNG content types are accepted by this policy; document metadata must include a SHA-256 digest, positive size, opaque document/subject references and a clean malware-scan result.
- Quarantined, unscanned, infected or malformed documents are unavailable. Legal-hold status does not block authorised reading; it blocks deletion/retention expiry in the storage lifecycle and must be enforced separately.
- This policy returns an internal object locator to a trusted storage adapter. Never return object keys, bucket paths or permanent URLs to browsers. The adapter must authorise each request, issue short-lived single-object signed URLs only after checks, keep buckets private, encrypt at rest/in transit, scan uploads, verify checksums and audit downloads.
- The policy does not implement upload, object storage, signed URL issuance, deletion, retention scheduling or malware scanning. Those require a separately tested private-storage adapter and operational controls.


## PostgreSQL creditor reporting adapter

- `src/postgres-creditor-reporting-adapter.ts` now implements the reporting transaction contract against a PostgreSQL-compatible pool interface.
- It validates session tenant/actor identifiers as UUIDs, begins a transaction, sets `app.tenant_id` and `app.actor_id` using parameterised transaction-local `set_config(..., true)`, and runs a parameterised case/account/ledger aggregate query under RLS.
- The report query scopes cases to the verified tenant and requested date range, maps terminal case states to `settled` and other active states to `open`, reads the current account verified outstanding balance and sums payment ledger entries posted within the requested period. Missing verified balances are invalid report data, not zero balances.
- The audit event is inserted into the append-only `audit_events` table in the same transaction. A failed report or audit write causes rollback; the connection is released on every path.
- The adapter does not create or resolve authentication sessions. A production server must inject a real identity-provider session resolver, require MFA, use a dedicated non-superuser/NOBYPASSRLS/non-owner database role and keep all database credentials server-side.
- The fake-pool tests prove adapter orchestration and SQL parameter scope only. A PostgreSQL CI integration suite with seeded tenant fixtures, cross-tenant read/write tests, rollback tests and the restricted production-like role remains required.
- The accounting interpretation of `accounts.verified_balance` and `ledger_entries.entry_type = 'payment'` must be confirmed by finance/legal reviewers before any operational reporting is relied upon.

- `src/creditor-reporting-http.ts` exposes a framework-neutral GET handler for the aggregate dashboard. It accepts only `from` and `to` query parameters, ignores tenant/actor/role values supplied in the URL, rejects other HTTP methods, and sets private no-store and basic response-hardening headers.
- The handler is not yet mounted as a public/private production route. The hosting application must inject the trusted server session resolver and mount it behind same-origin authentication, CSRF protections appropriate to the application, rate limits and access logging.


## Authentication and MFA implementation contract

See AUTHENTICATION-AND-MFA.md for the debt-owned durable authentication design, mandatory TOTP/recovery/session requirements, five-minute step-up policy and integration acceptance tests. The current session policy is deliberately post-verification only: it does not authenticate passwords, verify TOTP or JWT signatures, persist sessions, or issue cookies. Do not mount private reporting routes until a trusted server-side resolver and the listed security controls exist.


## PostgreSQL transactional workflow persistence
- `database/003_transactional_workflow.sql` adds a tenant-scoped workflow state registry and append-only event store with a tenant-scoped idempotency key.
- `src/postgres-transactional-workflow.ts` implements the transaction runner using parameterised PostgreSQL statements, transaction-local tenant/actor context derived from a verified server session, row-level `FOR UPDATE` locking, compare-and-set state updates, and atomic event insertion.
- The policy-approved transition and its event are committed in one transaction; a database error rolls both back. Concurrent retries for the same subject serialize on the state row before the idempotency lookup. Event equality compares parsed timestamps rather than timestamp string formatting.
- The runner rejects missing/invalid verified sessions and requires the event actor and tenant to match the resolved session. It does not accept browser-supplied actor or tenant authority.
- The workflow registry is a persistence primitive, not yet a complete projection into the existing `cases`, `mandates` or creditor-onboarding business tables. A production integration must atomically synchronise the appropriate domain record and this registry/event stream; until then it must not be treated as the system of record for those domain entities.
- The application database role must be non-superuser, `NOBYPASSRLS`, not a protected-table owner, and have only the required table privileges. The RLS context is not authentication and does not protect against SQL injection or compromised database credentials.
- CI now applies migration 003 and runs a disposable PostgreSQL test for transaction rollback, append-only event enforcement and cross-tenant isolation, in addition to the TypeScript adapter contract tests. A passing CI run is required before considering this stage accepted.


## Creditor report export policy

The pure policy module `src/creditor-export-policy.ts` is the mandatory authorisation gate before any export implementation is called. It allows only active creditor administrators or auditors with MFA verified within five minutes, exact server-derived tenant scope, unique approved aggregate fields, and a date range no longer than 366 days. Account-level data and unrecognised fields are rejected. The decision includes an audit-event payload; the trusted runtime must persist that event before generating or returning an export. The module does not create files, query data, or persist audit events. Export storage, encryption, expiry, download authorisation, rate limits, and audit persistence remain integration requirements.


## Private document storage orchestration

- `src/private-document-storage.ts` defines a storage-port contract for private quarantine upload, malware scanning, promotion of clean objects, and short-lived signed reads. The orchestration persists quarantined metadata before scanning and does not promote infected, failed or pending scans.
- Downloads resolve metadata using the server-derived organisation scope, apply the document access policy, persist the download audit event, and only then request a single-object signed URL capped at 60 seconds. Audit failure prevents URL issuance. Browser-supplied object keys are never accepted.
- `src/private-document-storage.test.ts` covers clean upload ordering, infected-file quarantine, cross-tenant denial, audit-before-URL ordering, and the 60-second URL cap.

- The upload orchestration now independently computes SHA-256 from the supplied bytes using Web Crypto, compares it with the storage adapter's reported digest, enforces a 15 MiB maximum, and checks PDF/JPEG/PNG magic signatures against the declared MIME type before persisting metadata. These checks reduce accidental/mislabelled content but do not replace provider-side re-reading and checksum verification of the stored object or full malware/content-disarm controls.

- This is a tested orchestration contract, not a production storage provider. A real adapter must implement private bucket policies, server-side encryption, TLS, checksum verification against bytes actually stored, content sniffing (not just declared MIME type), upload size limits, malware scanner isolation, safe object promotion, signed URL revocation/expiry, backup/retention/legal-hold enforcement, and tenant-scoped database access. Provider credentials remain server-side. Do not enable real uploads until these controls and an independent security review are complete.


## Document retention and legal holds

- `src/document-retention-policy.ts` permits only an active MFA-enrolled compliance officer to approve a retention-expiry candidate in the exact tenant, after the retention date has passed and a reason is recorded. Legal hold always blocks expiry approval.
- This module returns an auditable approval payload only. It does not delete objects, metadata or audit records. A production lifecycle worker must persist the approval event first, re-check legal hold and tenant scope transactionally immediately before deletion, preserve immutable audit evidence, and handle backups and statutory retention obligations.
- Tests cover legal hold, premature expiry, tenant mismatch, role restrictions, invalid dates and missing rationale.


## Document retention expiry — two-phase audited deletion contract

The retention execution orchestration is defined in `src/document-retention-execution.ts`. It is a provider-neutral service contract, not a deployed storage integration.

1. A verified, active, MFA-enrolled compliance officer requests expiry for a document in their own tenant. The pure retention policy checks the requested document snapshot, expiry date, reason and actor.
2. The repository must independently lock and re-read the document in a PostgreSQL transaction, re-check tenant scope, current retention date, legal hold and document state, append an immutable `retention.approved` event, set `approved_pending`, and commit before returning.
3. A second transaction must lock and re-read the row again. It must re-check tenant, hold and due date, append `retention.deletion_claimed`, set a unique claim identifier and `deleting` state, then commit before storage is called. Migration 005 blocks a new legal hold after a committed deletion claim.
4. The storage adapter receives only the server-resolved immutable object key and claim ID as an idempotency key. It must delete that exact private object, safely retry, and verify the provider's result.
5. A final transaction appends `retention.storage_deleted` or `retention.storage_delete_failed` and records the outcome. If outcome persistence fails after storage deletion, reconciliation must use the same claim ID; never silently treat it as complete.

Migration `005_document_retention.sql` adds tenant-scoped retention state and append-only retention events. The SQL integration test checks tenant isolation, blocks an unapproved claim, blocks legal-hold changes after claim, and rejects mutation of retention events.

**Implemented in this development branch:** the provider-neutral orchestration service, PostgreSQL transaction adapter, migration 005, and synthetic CI tests. The PostgreSQL adapter is not connected to a live application database; the private storage deletion provider, retry/reconciliation worker, legal-hold administration service, and production retention schedule remain unimplemented or unauthorised. CI uses synthetic data. No production documents are deleted.
