# CONNECTA Appeal Security & Privacy Acceptance

Status: **OPEN — release gate, not a certification**

This checklist applies to the appeal submission and reviewer routes:

- `POST /v1/safety/appeals`
- `GET /v1/admin/appeals`
- `PATCH /v1/admin/appeals/:id`

The appeal lifecycle CI suite proves transactional and database behavior. It does not prove production secret handling, transport security, operator identity, privacy compliance or resistance to external attack.

## 1. Reviewer authentication and session security

- [x] Select the IZAKHONO-owned FORTRESS Identity service as the trusted operator identity authority.
- [x] CONNECTA reviewer routes validate FORTRESS RS256 access tokens against configured issuer, dedicated audience, client ID and HTTPS JWKS.
- [x] Add server-side Authorization Code + PKCE start/callback/logout routes; validate signed state, ID-token nonce and access-token subject/assurance, and keep access tokens in short-lived HttpOnly cookies with CSRF protection for cookie-authenticated decisions.
- [x] Perform live FORTRESS userinfo/session validation on every protected reviewer request so disabled principals, revoked sessions and revoked per-principal scopes are rejected immediately; provider unavailability fails closed.
- [x] Require access-token type, expiry/issued-at, subject, token ID, fresh authentication time, `urn:fortress:loa:2` assurance and `otp` authentication method.
- [x] Enforce distinct `connecta.appeals.read` and `connecta.appeals.decide` scopes. FORTRESS grants scopes per principal; CONNECTA checks them on each request.
- [x] Reject local CONNECTA sessions and shared `CONNECTA_OWNER_KEY` possession as reviewer credentials. There is no local-account fallback.
- [x] Derive stored reviewer/audit attribution from immutable FORTRESS `iss` + `sub` after signature and claim validation; never accept caller-supplied identity.
- [x] Keep privileged appeal routes outside browser CORS.
- [ ] Merge and independently accept FORTRESS OIDC/MFA provider implementation in [PR #968](https://github.com/bevanshelton-netizen/izakhono-builder/pull/968).
- [ ] Configure and verify the real FORTRESS issuer, JWKS URL, dedicated CONNECTA audience/client ID, confidential client secret, exact callback URI, state secret, TLS and signing-key rotation in the approved runtime.
- [ ] Verify the existing FORTRESS/Creator interactive sign-in surface is available before the authorization request; the provider authorize endpoint requires an authenticated FORTRESS session.
- [ ] Provision the CONNECTA client and per-reviewer scopes through FORTRESS's audited owner/admin workflows; validate external identity-proofing records and secure invitation delivery.
- [ ] Verify invalid signature, wrong issuer/audience/client, unknown/retired key, expiry, stale/missing OTP, insufficient/revoked scope, provider outage and rate-limit failure all fail closed in the approved runtime.
- [ ] Verify TLS is enforced at every hop and bearer credentials are redacted from proxy, application, tracing, error and support logs.
- [ ] Confirm no public UI route or unrestricted cross-origin client can reach privileged review endpoints.

## 2. Abuse resistance and availability

- [ ] Confirm appeal submission limits are effective behind the actual production proxy. Validate the trusted client-IP strategy; do not trust arbitrary forwarded headers.
- [ ] Exercise invalid-password, unknown-case, repeated-pending-appeal and oversized-body paths without disclosing whether an email/account exists.
- [ ] Add monitoring and alerting for repeated failed appeal authentication, owner-key failures, unusual queue reads and decision conflicts.
- [ ] Verify rate-limit storage, expiry and behavior during database or proxy failure. Fail closed for privileged decisions if authorization/rate-limit dependencies fail.
- [ ] Confirm request timeouts and payload limits apply at both edge and engine.

## 3. Appeal data privacy and retention

- [ ] Publish a clear notice explaining why appeal statements and review records are collected, who can access them, how they are used, and how users can raise a privacy concern.
- [ ] Define and approve retention periods for appeal statements, reviewer notes, decision metadata and audit events. Document lawful holds and deletion/erasure exceptions.
- [ ] Provision each named reviewer through FORTRESS after the approved identity-proofing process, then issue only the individual `connecta.appeals.read` and/or `connecta.appeals.decide` scope through its restricted, audited owner/admin workflow.
- [ ] Verify queue-read-only principals cannot decide appeals, scope revocation is immediately enforced by CONNECTA authorization/userinfo checks, and regranting creates a new auditable grant event.
- [ ] Verify individually authenticated reviewer sessions are required, shared owner keys alone are rejected, revoked grants are immediately denied, and queue-read/decision audit records use the verified server-side reviewer subject rather than caller-supplied identity.
- [ ] Confirm appeal statements and reviewer notes are excluded from advertising, behavioural profiling, engagement ranking, model training and unrelated product analytics.
- [ ] Verify database backups, exports, support tooling and logs preserve the same access controls and retention policy. Avoid copying appeal text into logs.
- [ ] Review applicable South African privacy obligations, including POPIA, and any additional jurisdictions before public launch.

## 4. Fair review operations

- [ ] Publish understandable appeal eligibility, submission steps, expected response times and decision explanations.
- [ ] Establish reviewer guidance for conflicts of interest, evidence handling, child-safety escalation, urgent threats and lawful requests.
- [ ] Provide a way to correct mistaken account/case attribution and to escalate a decision where the process itself was defective.
- [ ] Ensure an appeal does not silently restore access; restoration occurs only through the recorded, case-scoped decision workflow.
- [ ] Test notice delivery, accessibility and user comprehension for both upheld and reversed outcomes.

## 5. Release evidence

For each completed item, record the verifier, date, release SHA, environment and sanitized evidence location. Never attach secrets, live appeal statements, personal credentials or unredacted personal data to the repository.

**Release rule:** this checklist remains OPEN until the operational controls above are verified for the intended runtime, an independent security review is completed, privacy/legal review is accepted, and the CONNECTA production-readiness evidence contract is satisfied. Passing CI alone does not close this gate.

## 6. Individual reviewer identity — explicit release blocker

**Status: OPEN — the relying-party and provider implementations are in separate unmerged PRs; no production identity boundary is configured.**

[PR #968](https://github.com/bevanshelton-netizen/izakhono-builder/pull/968) implements the FORTRESS OIDC provider, RS256/JWKS, Authorization Code + PKCE, privileged TOTP, single-use recovery codes, client/scope administration and principal lifecycle workflows. Its six applicable CI workflows pass on the recorded branch head, but the PR is not merged or independently security-accepted.

[PR #932](https://github.com/bevanshelton-netizen/izakhono-builder/pull/932) integrates CONNECTA as a FORTRESS relying party. CONNECTA now has server-side OIDC start/callback/logout routes using state, nonce and PKCE S256; it validates the ID-token nonce and access-token RS256 signature, exact issuer, dedicated audience and client ID, access-token type, token lifetime, immutable subject, fresh authentication time, `urn:fortress:loa:2`, `otp` and the permission-specific scope. Every protected request also calls FORTRESS userinfo, which checks the live access session, active principal and all current scope grants. Access tokens remain in short-lived HttpOnly cookies; cookie-authenticated decisions require same-origin CSRF validation. Queue read requires `connecta.appeals.read`; decisions require `connecta.appeals.decide`. Reviewer attribution is stored as the immutable `iss|sub` pair. CONNECTA local account sessions and shared owner-key possession are not accepted as fallback reviewer credentials.

This is source implementation and CI evidence, not production identity assurance. The runtime has not been configured with the verified FORTRESS issuer, JWKS URL, dedicated client ID/audience or TLS. The FORTRESS provider has not been deployed or independently accepted. Invitation records require an external identity-verification reference, but FORTRESS does not independently validate the proofing record; invitation delivery is manual. Owner break-glass recovery and MFA encryption-key rotation also remain open.

- [x] Select FORTRESS as the IZAKHONO-owned operator identity authority.
- [x] Implement FORTRESS OIDC Authorization Code + PKCE, RS256/JWKS, privileged TOTP and audited client/scope/principal administration in PR #968.
- [x] Integrate CONNECTA server-side Authorization Code + PKCE, state/nonce validation, RS256 token validation, dedicated audience/client checks, fresh OTP assurance, separate queue/decision scopes and live userinfo revocation checks in PR #932.
- [x] Reject CONNECTA local sessions and shared owner-key-only access for privileged appeal routes.
- [x] Derive audit attribution from verified FORTRESS `iss` + `sub`, not caller-supplied fields.
- [x] Add unit coverage for FORTRESS signature/issuer/audience/client/lifetime/MFA/scope/JWKS rotation and fail-closed behavior.
- [ ] Merge and independently accept both provider and relying-party code after human review.
- [ ] Provision the FORTRESS runtime, signing keys, MFA encryption key and dedicated CONNECTA client on verified IZAKHONO-owned infrastructure first, including the existing FORTRESS/Creator sign-in flow needed before `/oauth/authorize` can complete.
- [ ] Complete owner break-glass recovery, MFA key rotation/re-encryption, independent identity-proofing validation and secure invitation delivery.
- [ ] Run full runtime integration tests for valid/revoked reviewers, scope revocation, key rotation, provider outage, TLS and log redaction.
- [ ] Obtain independent security/privacy review and retain sanitized runtime evidence.

Do not describe reviewer identity integration as production-ready. Keep this gate OPEN until the FORTRESS provider and CONNECTA relying party are merged, independently reviewed, configured and verified in the approved runtime.
