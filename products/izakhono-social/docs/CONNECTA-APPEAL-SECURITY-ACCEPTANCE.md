# CONNECTA Appeal Security & Privacy Acceptance

Status: **OPEN — release gate, not a certification**

This checklist applies to the appeal submission and reviewer routes:

- `POST /v1/safety/appeals`
- `GET /v1/admin/appeals`
- `PATCH /v1/admin/appeals/:id`

The appeal lifecycle CI suite proves transactional and database behavior. It does not prove production secret handling, transport security, operator identity, privacy compliance or resistance to external attack.

## 1. Reviewer authentication and session security

- [x] Select the IZAKHONO-owned FORTRESS Identity service as the intended trusted operator identity authority. Its production trust boundary is NOT YET ACCEPTED: FORTRESS does not currently provide the required OIDC, asymmetric JWKS signing, privileged MFA, or complete reviewer provisioning/lifecycle controls. Track delivery in [FORTRESS OIDC issue #967](https://github.com/bevanshelton-netizen/izakhono-builder/issues/967).
- [ ] Verify that reviewer access requires an individually authenticated session and a server-managed, non-revoked `appeal_reviewers` grant. Shared `CONNECTA_OWNER_KEY` possession alone must not authorize appeal queue reads or decisions.
- [ ] Establish the assurance standard for reviewer identity (including MFA or equivalent controls where required), account recovery, session expiry, session revocation and emergency disable.
- [ ] Ensure reviewer accounts are provisioned only through an approved, restricted process; public self-registration must never confer reviewer privileges.
- [ ] Verify TLS is enforced at every hop and that bearer credentials are redacted from proxy, application, tracing, error and support logs.
- [ ] Confirm privileged routes are not exposed through public UI routes or unrestricted cross-origin clients. CORS allow-list entries must be exact trusted origins.
- [ ] Verify unauthenticated, invalid, expired, revoked-session, revoked-grant and insufficient-permission requests cannot read the queue or decide appeals. Capture sanitized evidence only.

## 2. Abuse resistance and availability

- [ ] Confirm appeal submission limits are effective behind the actual production proxy. Validate the trusted client-IP strategy; do not trust arbitrary forwarded headers.
- [ ] Exercise invalid-password, unknown-case, repeated-pending-appeal and oversized-body paths without disclosing whether an email/account exists.
- [ ] Add monitoring and alerting for repeated failed appeal authentication, owner-key failures, unusual queue reads and decision conflicts.
- [ ] Verify rate-limit storage, expiry and behavior during database or proxy failure. Fail closed for privileged decisions if authorization/rate-limit dependencies fail.
- [ ] Confirm request timeouts and payload limits apply at both edge and engine.

## 3. Appeal data privacy and retention

- [ ] Publish a clear notice explaining why appeal statements and review records are collected, who can access them, how they are used, and how users can raise a privacy concern.
- [ ] Define and approve retention periods for appeal statements, reviewer notes, decision metadata and audit events. Document lawful holds and deletion/erasure exceptions.
- [ ] Provision each named reviewer through the approved identity and account-provisioning boundary, then issue an individual, non-revoked `appeal_reviewers` grant through a restricted, audited administrative process. Explicitly grant only `can_read_queue` and/or `can_decide` as required.
- [ ] Verify read-only reviewers cannot decide appeals, revocation preserves grant history, and regranting creates a new auditable grant row.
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

**Status: OPEN — partial code implementation exists; trusted identity acceptance is not complete.**

At this revision, the appeal routes no longer authorize access with `CONNECTA_OWNER_KEY`. They require a CONNECTA local-account bearer session plus a server-managed `appeal_reviewers` grant. Queue-read and decision records derive the actor from the authenticated account UUID, and queue-read/decision permissions are separate. The branch acceptance script exercises distinct reviewer attribution, expired/revoked sessions, revoked grants, read-only permissions and spoofed identity fields.

This is meaningful progress, but it does **not** complete the required trusted operator identity boundary. CONNECTA currently has its own local account/password and session system, including public registration; no approved external operator identity provider, reviewer-only account-provisioning boundary, MFA/identity-assurance standard, or independently verified runtime configuration is evidenced in this repository. Reviewer grants are currently provisioned through restricted database administration rather than a reviewed operator access-management workflow. A CONNECTA account UUID proves which local account session was used; by itself it does not prove the named human reviewer has been vetted or strongly authenticated.

Track the CONNECTA application-layer reviewer controls in [Issue #961](https://github.com/bevanshelton-netizen/izakhono-builder/issues/961). The selected identity authority is the IZAKHONO-owned FORTRESS Identity service; its OIDC/MFA delivery and independent acceptance are tracked in [Issue #967](https://github.com/bevanshelton-netizen/izakhono-builder/issues/967). FORTRESS is the selected provider, not a currently verified production OIDC provider.

- [x] Select FORTRESS Identity as the intended IZAKHONO-owned operator identity authority.
- [ ] Implement and independently accept FORTRESS OIDC discovery, Authorization Code + PKCE, asymmetric signing/JWKS, MFA and restricted reviewer lifecycle controls (Issue #967).
- [ ] Register CONNECTA with its own OIDC audience and least-privilege reviewer scopes/roles; validate issuer, audience, signature, active subject and MFA assurance server-side.
- [x] Require an individual CONNECTA account session and a server-managed reviewer grant; shared owner-key-only access is rejected in branch acceptance tests.
- [x] Enforce separate least-privilege queue-read and decision permissions in the route guard.
- [x] Derive the audit actor and stored reviewer subject from the authenticated server-side account, not caller-supplied headers or body fields.
- [x] Add branch acceptance coverage for distinct reviewer identities, expired/revoked sessions, revoked grants, insufficient permissions and identity-spoofing attempts.
- [ ] Establish trusted reviewer identity proofing, restricted provisioning, MFA or equivalent assurance, and session/account lifecycle controls.
- [ ] Verify per-reviewer revocation, periodic access review, and fail-closed behavior in the approved identity boundary.
- [ ] Obtain independent security review and retain sanitized runtime evidence.

Do not describe this as a complete identity-provider integration. The identity blocker remains OPEN until the approved trust boundary and human reviewer assurance are implemented and independently verified.
