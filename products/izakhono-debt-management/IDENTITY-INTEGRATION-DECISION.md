# IZAKHONO DEBT OS — Identity integration decision

**Status: architecture decision; no identity provider is connected to the Debt OS.**

## Decision

The Debt OS will use an IZAKHONO-owned identity service running through the IZAKHONO Software NODE / owned runtime contract. The product will not depend on a laptop, local development machine, Cloudflare D1, or a third-party hosted identity vendor as its permanent authority.

The Debt OS PostgreSQL authentication schema remains the durable product data model for tenant-scoped credentials, MFA factors, recovery codes, sessions, one-time tokens and security events. A trusted NODE runtime service must mediate every privileged operation.

## Repository inspection findings

### IZAKHONO Identity

`products/izakhono-identity/src/identity.mjs` currently stores identities in a process-local JavaScript Map. The map is lost on process restart and does not implement password verification, MFA, durable sessions, or revocation. It is not a production authentication provider.

### FORTRESS Identity

`products/fortress-identity` contains a separate Cloudflare Worker + D1 implementation. Its documented milestone provides password login, signed short-lived access tokens, refresh rotation, CSRF/origin controls and D1-backed session revocation. Its own README explicitly says MFA enrollment/challenges, recovery codes, password reset, invitation workflows and administrative credential/role management are not implemented. It is Cloudflare/D1-specific and does not meet the Debt OS's required TOTP and PostgreSQL integration contract. It is useful as a security design reference, not a drop-in service.

### IZAKHONO Software NODE / HOST

`products/izakhono-host/SOFTWARE-NODE-V1.md` establishes the provider-neutral Software NODE contract and states physical hardware is not a prerequisite for logical node creation or workload scheduling. `OWNED-RUNTIME-V1.md` identifies the intended owned runtime, PostgreSQL and FORTRESS planes. These documents are architecture definitions; they are not proof that a live public NODE runtime, database, or secret facility has been activated.

## Required service boundary

The future Debt OS identity service must expose only narrowly scoped operations:

1. Resolve a canonical login identifier to a credential record without exposing whether an account exists to the public caller.
2. Verify passwords with a vetted Argon2id implementation and calibrated parameters on the actual owned runtime. No fast-hash, plaintext, or unreviewed fallback.
3. Enforce shared account/source rate limits before expensive verification and return generic failures.
4. Verify confirmed TOTP and atomically consume its time-step; require MFA before any session is issued.
5. Create a short-lived opaque session and hashed refresh/session token material inside a single trusted service boundary.
6. Resolve every request from a cryptographically validated, non-revoked durable session; derive tenant, actor, role, account status and session version from server-side records only.
7. Rotate refresh sessions atomically, detect reuse and revoke the affected family.
8. Consume invitation/reset tokens atomically, bind each token to a purpose and user, and revoke existing sessions after a successful password reset.
9. Emit append-only audit events without passwords, raw tokens, MFA secrets, raw email addresses or raw IP addresses.
10. Use a restricted PostgreSQL role with NOBYPASSRLS, not the schema owner or superuser; public/browser code must never receive database credentials.

## Integration sequence

- **A. Runtime proof:** identify the actual deployed NODE runtime interface, durable database connection, trusted secret/key facility, and workload identity. Verify them with non-sensitive health/acceptance evidence.
- **B. Password verifier:** select and test a maintained Argon2id implementation compatible with the owned runtime. Benchmark and record parameters; store only encoded Argon2id hashes.
- **C. Trusted service:** implement account lookup, generic verification, MFA challenge, durable session issuance and revocation behind the runtime's private service boundary.
- **D. Recovery flows:** implement invitation/reset issuance, one-time consumption, delivery through the approved IZAKHONO mail service, generic responses and session invalidation.
- **E. Abuse controls:** connect the shared atomic rate-limit backend and keyed identifier digests to login, MFA, reset and invitation endpoints.
- **F. Acceptance:** run concurrent replay/refresh tests, real PostgreSQL restricted-role RLS tests, multi-instance rate-limit tests, cookie/CSRF/origin tests, backup/restore, secret rotation, and end-to-end login/logout/revocation tests.
- **G. Release review:** independent security and POPIA review, then explicit production activation approval.

## Hard release gate

Until all steps pass on a verified IZAKHONO-owned Software NODE runtime, no public login, real user credential, real debtor/creditor record, invitation, password-reset delivery, payment or collection action may be activated.

A passing CI suite proves the code paths exercised in CI only. It does not prove a production identity service, a deployed NODE, public HTTPS, a live database, or legal/regulatory authorisation.
