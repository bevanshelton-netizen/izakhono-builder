# IZAKHONO YOUNG ENTREPRENEURS — authorization model

Status: implementation contract for the application service. No route handler, database policy, or runtime is claimed to exist.

## Trust boundaries

1. FORTRESS authenticates adults and supplies the verified principal/session result. The application must perform live-session validation on every protected request.
2. The application resolves programme membership, role, guardian links, cohort assignments, learner enrolments, and consent from trusted records. Browser fields never establish authority.
3. The application service is the only intended caller of the programme database. No browser or learner client receives database credentials.
4. PostgreSQL row-level security is defence in depth, not a substitute for application authorization. A caller able to execute arbitrary SQL as a shared application role may be able to alter transaction-local custom settings; do not describe a client-settable GUC as a security boundary against SQL injection or a compromised service.
5. NODE01 is the intended software-defined primary execution environment. Its present availability and the database/identity bindings must be independently verified before activation.

## Request authorization sequence

For every protected request, in this order:

1. Validate request origin/CSRF requirements and apply rate and payload limits.
2. Validate the FORTRESS token and introspect the live session. Reject expired, revoked, malformed, wrong-issuer, wrong-audience, or wrong-tenant sessions.
3. Resolve the adult principal to an active membership for the requested programme. Ignore caller-supplied role and tenant claims.
4. Resolve resource scope from database relationships:
   - Guardian: verified, non-revoked guardian link to the learner, plus current consent for the requested purpose.
   - Educator/facilitator: active staff assignment to the cohort and active learner enrolment in that cohort.
   - Programme administrator: active membership and programme-level permission; sensitive actions still require explicit policy.
5. Check resource programme, cohort, learner, consent and status together. Return the same not-found response for unknown and out-of-scope learner identifiers.
6. Execute the authorized operation in a transaction. Derive completion and reward values on the server; enforce idempotency with database uniqueness and transaction handling.
7. Write an audit event in the same transaction for privileged reads/writes and all consent, sharing, enrolment, completion, reward, and administrative state changes.
8. Return the minimum data needed for the task. Never return birth date unless a documented operational need requires it.

Any missing, stale, ambiguous, or unavailable authority fails closed. Do not fall back to browser localStorage, cached roles, or an unverified identity response.

## Permission matrix

| Operation | Guardian | Educator / facilitator | Programme admin |
|---|---|---|---|
| View learner | Verified linked learner + purpose consent | Assigned cohort + active enrolment | Programme scope |
| Create learner | No | Only if explicitly delegated | Yes |
| Change consent | Verified guardian link only | No | No; may administer workflow but cannot grant consent |
| View lessons | Linked learner's permitted age band | Assigned cohort | Programme scope |
| Record completion | No direct award authority | Assigned cohort, supervised activity | Only through audited correction workflow |
| View portfolio | Linked learner + portfolio consent | Assigned cohort, purpose-limited | Only if operationally necessary and audited |
| Share portfolio | No public sharing; guardian-controlled permitted recipients | No independent public sharing | No override of missing media consent |
| View points | Linked learner | Assigned cohort | Programme scope |
| Adjust points | No | No | Compensating ledger event with reason and audit |
| View audit | No | No | Authorized programme/security role |

This matrix is a minimum contract. The implemented policy must be narrower where the purpose or learner age requires it.

## Database enforcement requirements

- Add programme identifiers to programme-owned child tables and use composite foreign keys to prevent cross-programme references.
- Enable and FORCE ROW LEVEL SECURITY on every programme-owned table before any production data is stored.
- Use a non-owner, non-superuser, non-BYPASSRLS application database role with only required grants.
- Do not grant browser clients direct table access.
- Treat transaction-local programme/actor context as a server-supplied filter, not independent proof of identity. Validate the authorization path in the service and test SQL-injection assumptions explicitly.
- Deny UPDATE/DELETE on audit and points history to normal application roles. Use compensating events for corrections.
- Make published lesson versions immutable; completions must reference the exact published version.
- Keep consent decisions as append-only history and define one transaction-safe effective-consent rule. Withdrawal must block new processing immediately.
- Enforce same-programme relationships for guardian links, cohort staff, enrolments, completions, projects and audit references with database constraints, not only application checks.

## Required security tests

1. No FORTRESS session, expired session, revoked session, and identity-service outage each deny access.
2. A guardian cannot read an unlinked learner, a pending/unverified link, or a learner after link revocation.
3. A guardian cannot read or process a purpose after its consent is withdrawn.
4. An educator cannot access an unassigned cohort or a learner not actively enrolled in the assigned cohort.
5. Every cross-programme foreign-key combination is rejected by PostgreSQL.
6. An unscoped database session returns no programme records.
7. The application database role cannot bypass RLS, change/delete audit history, or change/delete points history.
8. Two concurrent completion retries create one completion and one points award.
9. Browser-tampered points, role, tenant, age band, consent and learner identifiers never grant authority.
10. Private projects remain private unless a separately authorized share event exists.
11. A failed audit insert rolls back the protected state change.
12. Backup restore and migration rollback succeed in an isolated disposable environment.

## Release gate

This contract is not evidence that any of the controls above are implemented. Production remains NO-GO until code, database policies/grants, automated tests, backup/restore evidence, privacy review, and authenticated runtime checks are completed against the actual IZAKHONO services.
