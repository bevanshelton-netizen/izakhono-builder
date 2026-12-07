# NODE01 — Deployment Readiness Runbook

**Status: NOT READY FOR PRODUCTION DEPLOYMENT.** This runbook is the controlled path from the current source-verified implementation to an independently verified owned staging deployment and, later, production.

NODE01 is software-defined infrastructure. Physical hosts, VMs, containers and cloud services are replaceable execution environments.

## Current verified source capabilities

- Node control API routes and fail-closed deployment checks.
- Liveness-only heartbeat; node-reported health/release cannot promote readiness.
- Ed25519 node-key enrollment, rotation and revocation.
- Owner-authorized short-lived challenge issuance.
- Node-signed attestation statement verification.
- HTTPS independent evidence-provider client with pinned Ed25519 public key, signed envelope, freshness, expiry and complete challenge/workload/release binding checks.
- Atomic persistence adapter contract and SQL proposal.
- Unit, HTTP integration, provider and end-to-end signed-attestation tests.

Source CI is not runtime proof. The independent evidence provider and its real probes, database migration, owned node and public edge still need isolated staging validation.

## Required runtime configuration

Set in the trusted secret/configuration manager only. Never commit values to Git, paste private keys into tickets, or expose them in logs.

| Variable | Purpose |
|---|---|
| `IZAKHONO_CONTROL_TOKEN` | Existing owner/control API bearer secret; rotate before production and replace with verified owner/operator identity integration |
| `SUPABASE_URL` | Approved database API URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service credential; never expose to browser/client |
| `SUPABASE_SCHEMA` | Expected schema, normally `one` |
| `NODE01_EVIDENCE_PROVIDER_URL` | HTTPS endpoint of independently operated observer |
| `NODE01_EVIDENCE_PROVIDER_TOKEN` | Server-to-server observer credential |
| `NODE01_EVIDENCE_PROVIDER_ID` | Pinned provider identity |
| `NODE01_EVIDENCE_PROVIDER_PUBLIC_KEY_PEM` | Ed25519 public key used to verify observer-signed evidence |

Provider signing private key remains exclusively with the independent provider. NODE01 node signing private key remains on the node in protected key storage. Neither private key is a platform environment variable for this control API.

## Required external provider contract

The observer must independently establish:
1. The authorized node and workload are reachable and serving the expected workload.
2. The actual deployed image/artifact digest matches the challenge release digest.
3. The node security posture satisfies the approved baseline (identity, patch/configuration posture, protected secrets, runtime integrity and required controls).
4. Evidence is fresh, bound to the one-time challenge and retained in an auditable provider record.

It must not merely echo health/security booleans supplied by the node. The provider must sign the complete envelope with its pinned Ed25519 key. Any absent, stale, invalid, mismatched or unavailable evidence is a hard failure.

## Database gate — no implicit permission

The SQL at `database-proposals/node-attestation-persistence.sql` is a proposal, not a migration already applied.

Before applying it:
- Create a disposable PostgreSQL/Supabase project with schema and roles matching the approved target.
- Confirm every referenced `one.node_registry` and `one.node_events` column, type, enum/check constraint, timestamp and trigger.
- Confirm `gen_random_uuid()` availability and role membership.
- Run a SQL parser and apply/rollback test on the disposable project.
- Verify RLS, table grants, function ownership, SECURITY INVOKER behavior, search_path and EXECUTE privileges as anon, authenticated and service_role.
- Test two concurrent commits for one challenge: exactly one must succeed.
- Test event insert failure: readiness, evidence and challenge consumption must all roll back.
- Test key rotation/revocation and ensure revocation clears prior readiness/evidence flags.
- Test restart persistence and audit evidence retention.
- Obtain explicit owner approval before any production migration.

## Staging acceptance sequence

1. Build immutable workload artifact and record its SHA-256 digest.
2. Provision an isolated owned staging node; enroll its Ed25519 public key through the owner-authenticated route.
3. Provision the independent observer on a separate trust boundary and pin its public key in the control runtime.
4. Run health/security probes against the actual node/workload; validate the observer's signing key and evidence records.
5. Apply the reviewed database migration only to disposable staging after explicit staging authorization.
6. Issue challenge for exact node, workload, environment and release digest.
7. Submit the node-signed statement and verify independent observer signature/bindings.
8. Confirm atomic challenge consumption, append-only evidence and audit event; confirm node enters READY only after commit.
9. Attempt replay, stale evidence, wrong node, wrong release, revoked key, provider outage and audit failure; all must fail closed.
10. Deploy only the approved digest to staging and independently verify runtime health, security and revision after restart.
11. Exercise drain/recovery and replacement-node failover without bypassing FORTRESS or audit.
12. Verify owned HTTPS/TLS edge and smoke-test the real user journey.

## Production release authorization

Production requires a separate, explicit release decision after all staging evidence is reviewed. Do not promote from CI green, a successful unit test, a configured URL, a database proposal, or a dashboard status alone.

Required artifacts:
- source commit and immutable image digest;
- successful CI run IDs on the exact release commit;
- provider trust and probe test report;
- disposable database migration/concurrency report;
- approved migration checksum and owner approval;
- staging attestation, readiness, deployment and recovery receipts;
- security review and rollback plan;
- public HTTPS/TLS and end-to-end smoke evidence;
- named release authorization.

## Rollback

- Stop new workload scheduling and drain the affected node.
- Revoke compromised node/provider key through audited lifecycle.
- Roll back the application artifact to the last independently verified digest.
- Do not reverse an applied schema migration automatically; use a reviewed forward repair or tested rollback plan.
- Preserve append-only evidence and audit records.
- Verify readiness remains false until fresh evidence passes.

## Current blockers

- Real observer service and independent health/security probe adapters have not been provisioned or independently verified.
- Database SQL remains unapplied; disposable PostgreSQL integration suite remains outstanding.
- Owner/operator identity needs a stronger production identity mapping than the current shared control bearer.
- No owned staging node, production deployment or public edge has been verified by this work.

**No deployment is authorized by this document.**
