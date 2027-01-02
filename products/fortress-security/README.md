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

## Continuous assurance — FORTRESS ONION CYCLE

FORTRESS now includes a twelve-layer, outside-in assurance cycle. It advances only on evidence-backed verification or explicitly approved risk acceptance, reopens affected layers when GUARDIAN signals changes, and restarts at layer 1 after layer 12. The cycle engine is exported through the control plane. See [FORTRESS-ONION-CYCLE.md](./FORTRESS-ONION-CYCLE.md) for the operating rules and production integration boundary.

`FortressAssuranceService` now orchestrates the state machine, persistence and authorization gates. Completing layer 12 writes the completed cycle and creates the next cycle at layer 1 with a deterministic, retry-safe cycle ID. The bounded `runFortressAssuranceScheduledJob` adapter is designed for the existing IZAKHONO Scheduler: each invocation assesses at most one layer, advances only on verified evidence, and never performs remediation or risk acceptance. Its `ASSURANCE_WORKER` identity cannot approve residual risk; OWNER approval remains separate. GUARDIAN signals require a tenant-scoped active-key provider, the Ed25519 signature verifier and a dedicated GUARDIAN service role. These source adapters are implemented and CI-tested; they are not represented as a live production scheduler, configured production database, or connected GUARDIAN identity until the IZAKHONO runtime is provisioned and verified.

## Continuous assurance persistence

The ONION CYCLE state machine is exported through the FORTRESS control plane. `PostgresAssuranceStore` adds tenant-scoped PostgreSQL snapshot persistence, append-only cycle events, and a SHA-256 linked snapshot chain. `PostgresAssuranceAuditStore` provides the durable audit sink used by the authorization gate; it verifies idempotent event replays and fails closed on conflicting audit IDs. Loads fail closed when the stored chain is absent or fails verification. Apply `migrations/0001_assurance_cycle.sql` only through the IZAKHONO migration authority after reviewing the target database and permissions; application startup never applies migrations or creates privileged roles.

The adapter accepts an injected PostgreSQL pool and does not obtain credentials, elevate roles, or connect to production by itself. The migration enforces PostgreSQL row-level security on cycle, snapshot, cycle-event and authorization-audit tables, uses a transaction-local tenant context, and blocks UPDATE, DELETE and TRUNCATE through database triggers across all assurance history tables. Parameterized tenant predicates remain in every adapter query; RLS is defense in depth, not a substitute for authenticating the principal before setting tenant context. `FortressAssuranceService` combines it with the role-scoped assurance gate; read access is available to authorized roles, cycle management is limited to OWNER and SECURITY_ADMIN, risk acceptance is OWNER-only, and GUARDIAN can submit only authenticated signals. The database owner must provision a least-privilege tenant-scoped application role, backups, monitoring and restore testing. Database superusers can bypass ordinary table triggers; independent backups and access controls remain necessary.


## Assurance API adapter

`createEd25519GuardianSignalVerifier` verifies signed GUARDIAN signals against an injected tenant-scoped active public-key provider. The scheduler adapter is compatible with the IZAKHONO Scheduler job/worker contract; recurrence and owned runtime placement are configured there, not silently activated by this source change. `createFortressAssuranceHttpHandler` exposes authenticated, framework-neutral endpoints for cycle creation, tenant-scoped reads, layer evidence updates, reopening, GUARDIAN signals and cycle advancement. The host must inject its trusted identity resolver and mount the handler behind the existing network, request-rate and runtime controls. The adapter enforces JSON schema boundaries, a 64 KiB body limit, no-store responses and non-disclosing server-error messages. It does not create a public listener or bypass the host's authentication system.

See [IZAKHONO-SCHEDULER-INTEGRATION.md](./IZAKHONO-SCHEDULER-INTEGRATION.md) for the existing Scheduler worker contract and activation gates.
