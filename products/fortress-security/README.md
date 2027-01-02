# IZAKHONO FORTRESS SECURITY™

Authorized defensive vulnerability discovery, remediation planning, retesting, verification and security-history platform.

## Purpose

FORTRESS SECURITY is the defensive scanning layer of the IZAKHONO security fabric. It inspects explicitly authorized assets, identifies exposed services and high-confidence configuration weaknesses, produces explainable findings, and verifies remediation after changes.

**Flow:** `AUTHORIZE → DISCOVER → ASSESS → PRIORITIZE → REMEDIATE → RESCAN → VERIFY → EVIDENCE`

## Recursive onion-cycle (governing operating model)

FORTRESS must continuously examine the system from the outermost layer inward. Every layer passes through DISCOVER, INSPECT, TEST, VALIDATE, HARDEN, RETEST, DOCUMENT and VERIFY. After the innermost layer is verified, the next cycle automatically restarts at external exposure. New findings can reopen any earlier layer without discarding historical evidence. There is no permanent-finished state. The deterministic implementation and full operating standard are in [ONION-CYCLE.md](./ONION-CYCLE.md) and `src/onion-cycle.ts`. The append-only hash-chained journal records accountable actors, stores each phase-evidence item once rather than copying the full history into every state snapshot, and its PostgreSQL adapter is in `src/cycle-journal.ts`; cycle orchestration is in `src/cycle-service.ts`; authenticated role and tenant enforcement is in `src/cycle-access-service.ts`; the framework-neutral authenticated HTTP handler is in `src/cycle-api.ts`; signature-verified high-confidence GUARDIAN event reopening is handled by `src/guardian-cycle-bridge.ts`. The owned runtime package in [`runtime/`](./runtime/README.md) compiles and serves the API behind IZAKHONO HOST/Caddy, verifies short-lived Ed25519 access sessions and revocations, consumes independently signed one-time change approvals, and accepts signed GUARDIAN events with tenant-scoped replay protection. The PostgreSQL migration and role bootstrap are included; they must be executed and verified by the IZAKHONO migration controller before the service is started.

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

The reference file store is not a production multi-tenant database. The owned PostgreSQL runtime includes tenant row-level security and append-only journal controls, but its migration, key integrations, encryption-at-rest configuration and deployment have not yet been executed or independently verified. Do not place production customer security data in the reference file store.
