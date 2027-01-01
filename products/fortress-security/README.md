# IZAKHONO FORTRESS SECURITY™

Authorized defensive vulnerability discovery, remediation planning, retesting, verification and security-history platform.

## Purpose

FORTRESS SECURITY is the defensive scanning layer of the IZAKHONO security fabric. It inspects explicitly authorized assets, identifies exposed services and high-confidence configuration weaknesses, produces explainable findings, and verifies remediation after changes.

**Flow:** `AUTHORIZE → DISCOVER → ASSESS → PRIORITIZE → REMEDIATE → RESCAN → VERIFY → EVIDENCE`

## Persistent security history

The v1.4 persistence layer stores every completed scan under a timestamped record, the current remediation ledger, and evidence digests for traceability. This enables later comparisons and regression detection.

`FileFortressStore` is the local/owned-node reference implementation. Storage is deliberately behind a small interface so an IZAKHONO-owned database, object store, or encrypted security vault can replace it without changing scanner logic.

## Safety boundary

- Scans require `FORTRESS_AUTHORIZED_SCAN=1`.
- Every target must be explicitly listed in the scan scope.
- No credential guessing, password spraying, exploit execution, destructive testing, persistence, malware, or unauthorized target discovery.
- The implementation uses safe TCP connection checks and HTTP/TLS inspection only.
- Findings are evidence-backed signals and are not proof of compromise.

## v1 checks

- HTTP security headers
- HTTP TRACE exposure
- exposed `phpinfo.php`
- exposed `.env` path detection (without retrieving secrets)
- TLS certificate expiry/hostname validation
- common management/database service exposure by explicit port list
- service exposure severity and remediation guidance
- deterministic JSON evidence records via SHA-256 digest

## Lifecycle

`AUTHORIZE → SCOPE → SCAN → STORE → REMEDIATE → RESCAN → VERIFY → STORE → AUDIT`

Production deployment, encryption-at-rest guarantees and multi-tenant isolation are not claimed by this reference store. Those controls must be implemented and verified before production security data is used.

## Recovery approval persistence

`createPostgresFortressRecoveryGate` composes the recovery authorization gate with `createPostgresRecoveryAuditStore`, the IZAKHONO-owned PostgreSQL adapter for durable recovery requests, approvals and audit events. Apply `migrations/0001_recovery_audit.sql` only through the approved database migration process. The migration enforces tenant row-level security using the transaction-local `app.fortress_tenant_id`, append-only triggers, row-level security on both ledgers, and an atomic unique consumption record so an approval must follow a recorded request and can be consumed for execution only once. The application connection must use a least-privilege role without `BYPASSRLS`; migration ownership and grants must be managed separately. The adapter does not install the schema, configure credentials, or claim that a live database has been connected.

Recovery execution remains fail-closed unless a matching allowed approval is durably present and atomically consumed for the same tenant, request, resource, requester and authenticated approver.
