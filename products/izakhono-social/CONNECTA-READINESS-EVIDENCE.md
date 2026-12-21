# CONNECTA Production Readiness Evidence Contract

CONNECTA uses a fail-closed, provider-neutral production state machine. It verifies the approved logical software runtime and the exact immutable release; it does not require a particular physical server or hardware identity.

## State machine

`SOFTWARE PACKAGED -> APPROVED RUNTIME -> LOCAL CONNECTA PROOF -> FAILOVER/RECOVERY -> SECURITY -> EDGE/TLS -> EXTERNAL HTTPS -> PRODUCTION READY`

The machine-side state runner is:

`CONNECTA-READINESS-STATE.sh`

It writes a protected JSON report and **never changes DNS, FORTRESS, EDGE/TLS, routing, or `.izakhono.json`**.

## Required evidence files

Place these under `/var/lib/izakhono/evidence/connecta` (or set `CONNECTA_EVIDENCE_ROOT`):

| File | Required evidence |
| --- | --- |
| `runtime.ok` | Approved logical runtime identity and provider |
| `health.ok` | Actual web + engine health on the selected runtime |
| `persistence.ok` | Registration/login and persisted application data proof |
| `backup_restore.ok` | PostgreSQL/media backup integrity and non-destructive restore proof |
| `failover.ok` | Controlled failover and failback proof |
| `security.ok` | Secrets, encryption, private DB/admin ports and security checks |
| `edge_tls.ok` | FORTRESS/EDGE/TLS and approved DNS proof |
| `external_https.ok` | Independent outside-network HTTPS acceptance |

Each artifact is JSON and must include at least:

```json
{
  "status": "PASS",
  "evidence_source": "<actual runtime or independent verifier>",
  "checked_at_epoch": 0,
  "release_sha": "<40-character immutable Git SHA>",
  "runtime_id": "<logical runtime identity>",
  "runtime_provider": "<approved runtime provider>",
  "physical_hardware_required": false
}
```

The gate accepts only the verifier identity assigned to each evidence class: `software-runtime-execution`, `prove-failover-evidence.sh:approved-runtime-operator`, `prove-security-evidence.sh:approved-runtime-execution`, `prove-edge-tls-evidence.sh:approved-runtime-edge-verification`, or `prove-external-https-evidence.sh:independent-external-execution`. It rejects inferred, topology-only, CI-only, repository-only and simulated evidence. All artifacts must identify the same release SHA, logical runtime ID and provider, and must be fresh within the configured evidence window. Logical node IDs such as `NODE01` remain valid; physical hardware is not a prerequisite.

The local runtime launcher generates the first four artifacts only after actual deployment, health, persistence, backup and restore checks pass. Failover, security, EDGE/TLS and external HTTPS require their respective independent/operator verifiers.

## Promotion rule

Only when all eight artifacts validate as `PASS` does the state machine emit:

`CONNECTA_PRODUCTION_READINESS=PRODUCTION_READY`

Anything missing, malformed, inconsistent, stale, or failed produces `NOT_READY` and exit code `4`.

A passing state-machine result is **permission to perform the final promotion procedure**, not evidence that promotion already occurred.

## Appeal security and privacy gate

The appeal-review lifecycle has a separate operational acceptance checklist: [`docs/CONNECTA-APPEAL-SECURITY-ACCEPTANCE.md`](docs/CONNECTA-APPEAL-SECURITY-ACCEPTANCE.md). It remains OPEN until owner-secret custody, trusted admin access, TLS/log redaction, abuse monitoring, privacy/retention, fair-review operations and independent security/privacy acceptance are evidenced for the intended runtime. CI success alone does not satisfy this gate.

## Repository CI evidence — FORTRESS OIDC appeal reviewer integration

The appeal lifecycle and FORTRESS OIDC relying-party integration passed all six applicable pull-request workflows on branch `feat/connecta-safety-appeal-review-v1`, exact source commit `b6628183f65b6ba15e607699fe61c834dab24399` (2026-12-08).

Verified checks on this exact SHA:
- CONNECTA CI — engine build, single-container bundle, owned-stack boot, schema bootstrap, database-backed appeal acceptance, web-to-engine runtime, recovery and backup/restore (`48060806799`).
- CONNECTA CI — web typecheck/build, engine syntax/unit tests, compose topology, readiness gates and runtime manifest checks (`48060806950`).
- IZAKHONO Builder CI — repository validation (`48060806930`).
- OpenAI Independence CI (`48060806690`).
- NODE01 Architecture Invariant (`48060806910`).
- IZAKHONO Application Manifest Validation (`48060806738`).

CONNECTA reviewer routes now accept only FORTRESS RS256 access tokens with exact issuer, dedicated audience and client ID, access-token type, bounded lifetime, fresh `auth_time`, `urn:fortress:loa:2`, `otp`, and the permission-specific scope. Queue read requires `connecta.appeals.read`; decisions require `connecta.appeals.decide`. Reviewer attribution is the immutable `iss|sub` pair. CONNECTA local-account sessions and shared owner-key possession are rejected as reviewer credentials.

FORTRESS verifier unit tests cover signature/issuer/audience/client/lifetime/MFA/scope validation, unknown/retired key refresh, private-JWK rejection and fail-closed provider unavailability. Database-backed acceptance covers transactional appeal decisions, scoped restoration/concurrency, FORTRESS subject audit attribution, local-session rejection, shared-key-only rejection and invalid-credential throttling.

This is repository CI evidence only. It does not prove that FORTRESS has been deployed, that issuer/JWKS/client configuration or secrets are provisioned, or that runtime TLS, independent identity proofing, privacy, independent security review, external HTTPS or production readiness have passed. No production deployment, remote migration, DNS/routing change, key provisioning or traffic cutover has occurred.
