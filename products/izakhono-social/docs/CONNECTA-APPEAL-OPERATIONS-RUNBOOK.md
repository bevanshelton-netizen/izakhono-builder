# CONNECTA Appeal Review — Operational Acceptance Runbook

Status: **PRE-RELEASE PROCEDURE — NOT EVIDENCE OF COMPLETION**

This runbook turns the appeal security/privacy checklist into an ordered verification procedure. It does not authorize production changes. Complete each procedure in the intended environment under the organization's change-control process. Use sanitized evidence only.

Related documents:
- [Appeal Security & Privacy Acceptance](CONNECTA-APPEAL-SECURITY-ACCEPTANCE.md)
- [CONNECTA Readiness Evidence](../CONNECTA-READINESS-EVIDENCE.md)

## 0. Change record and scope

Before testing, record:

| Field | Required value |
|---|---|
| Change/ticket reference | Approved change identifier |
| Verifier | Named individual and role |
| Independent reviewer | Named security/privacy reviewer |
| Source revision | Exact commit SHA |
| Environment | Owned test, staging, or production |
| Date/time | Timestamp with timezone |
| Runtime/build identity | Verified deployed artifact/version |
| Evidence location | Access-controlled location; no secrets or personal appeal text |

Confirm the intended runtime and data boundary. Prefer the IZAKHONO-owned CONNECTA environment first. Any external runtime must have a documented purpose, data-flow boundary, access controls, and reversible migration/rollback path. Do not infer production status from a CI run, branch preview, or a URL containing an environment label.

## 1. Trusted reviewer identity boundary

1. Use IZAKHONO-owned FORTRESS as the operator identity authority. The provider implementation is tracked in [PR #968](https://github.com/bevanshelton-netizen/izakhono-builder/pull/968); CONNECTA's relying-party integration is tracked in [PR #932](https://github.com/bevanshelton-netizen/izakhono-builder/pull/932). Both must be merged and independently accepted before production use.
2. Configure these values in the approved CONNECTA runtime: `FORTRESS_OIDC_ISSUER`, `FORTRESS_OIDC_AUDIENCE`, `FORTRESS_OIDC_CLIENT_ID`, `FORTRESS_OIDC_JWKS_URL`, `FORTRESS_OIDC_REDIRECT_URI`, `FORTRESS_OIDC_CLIENT_SECRET`, `FORTRESS_OIDC_MAX_AUTH_AGE_SECONDS`, `CONNECTA_OIDC_STATE_SECRET` and (if needed) `CONNECTA_OIDC_SUCCESS_REDIRECT`. `FORTRESS_OIDC_REDIRECT_URI` must exactly equal `https://<CONNECTA-host>/v1/admin/appeals/auth/callback`. Keep client/state secrets in the approved secret manager; do not put them in source, tickets or logs. Do not use placeholder values or an external provider fallback.
3. Register the CONNECTA client in FORTRESS with exact HTTPS redirect URIs, mandatory MFA, and only the required queue-read/decision scopes. Store its client secret in the approved secret manager; never place it in source, tickets or logs.
4. Verify the reviewer login flow. Start queue-read login at `GET /v1/admin/appeals/auth/start?permission=read`; start decision-maker login at `GET /v1/admin/appeals/auth/start?permission=decision`. CONNECTA creates state, nonce and PKCE S256, then redirects to FORTRESS. The callback validates the signed state cookie, exchanges the code server-side, validates the ID-token nonce and access-token claims, confirms the live subject through FORTRESS userinfo, and sets short-lived HttpOnly access and CSRF cookies. Every protected reviewer request repeats live userinfo validation so session/account/scope revocation is immediate; provider outage fails closed. The reviewer must already have an authenticated FORTRESS session; verify the approved FORTRESS/Creator sign-in surface and restart authorization after login if required.
5. Grant each named reviewer only `connecta.appeals.read` and/or `connecta.appeals.decide` through FORTRESS's owner/admin API. FORTRESS records the grantor and reason. Any principal with a protected scope must complete TOTP before receiving a full session.
6. Verify CONNECTA derives the audit actor from immutable `iss|sub`. Do not accept local CONNECTA account IDs, request headers, request-body identity fields or the shared owner key as reviewer credentials.
7. Revoke scope grants through FORTRESS and verify CONNECTA denies access immediately. Revoke the principal's FORTRESS sessions when their account access ends. Preserve grant/revocation audit history.
8. Test wrong issuer/audience/client, invalid signature, unknown/retired `kid`, expired token, stale/missing OTP, insufficient/revoked scope, disabled principal, revoked session, userinfo outage and rate-limit dependency failure. All privileged routes must fail closed.
9. Invitation tokens are issued by FORTRESS after the inviter records an external identity-verification reference. The reference is not independently validated by FORTRESS in this milestone; deliver tokens only through an approved trusted channel. Do not assume email delivery is implemented.

**Pass evidence:** approved identity-provider decision, merged/reviewed provider and relying-party SHAs, verified issuer/JWKS/client configuration, reviewer identity-proofing and scope-grant records, MFA assurance, revocation tests, and sanitized audit records showing distinct `iss|sub` identities.

## 2. Trusted operator access

1. Confirm the reviewer has been identity-verified under the organization's approved human-proofing procedure. Record the verification reference and approving person.
2. Ensure the principal is provisioned in FORTRESS through a one-time invitation. The inviter records the proofing reference and reason; deliver the invitation token through a trusted channel.
3. Register CONNECTA as a dedicated confidential client with a dedicated audience. Do not reuse Creator's audience or any unrelated client secret.
4. Grant only the scope needed for the person's work. Queue readers receive `connecta.appeals.read`; decision-makers receive `connecta.appeals.decide`. Do not grant both by default.
5. Confirm first login requires TOTP enrollment for any principal with a protected reviewer scope. Password-only sessions must fail live introspection and refresh.
6. Verify a reviewer with read scope cannot decide appeals. Verify a principal with no active grant cannot read the queue or decide, even if they have a valid FORTRESS session.
7. Revoke a reviewer scope through the FORTRESS administrative endpoint with a reason. Confirm CONNECTA authorization and userinfo checks reject the revoked scope. Regranting must create an auditable grant event.
8. For a mover, use the FORTRESS role-change workflow; it revokes existing sessions and protected scope grants. Reassess and regrant only the scopes still required.
9. For a leaver, disable the FORTRESS principal; this revokes sessions and protected scope grants. Confirm CONNECTA denies the next request.
10. For a lost authenticator on a non-owner principal, use the identity-proofed FORTRESS MFA-reset workflow. The principal must enroll a new authenticator. Owner recovery is a separate break-glass process and is not available through ordinary admin routes.
11. Use `POST /v1/admin/appeals/auth/logout` with the same-origin `Origin` and `x-connecta-csrf` header to revoke the FORTRESS access token and clear reviewer cookies. Confirm revocation succeeds; local cookies are cleared even if the provider is temporarily unavailable.

**Pass evidence:** reviewer roster, identity-proofing reference, FORTRESS invitation and lifecycle audit, per-person scope-grant/revocation records, MFA enrollment/challenge evidence, successful state/nonce/PKCE login and logout/revocation tests, same-origin CSRF rejection tests, and sanitized CONNECTA authorization tests.
## 3. TLS, proxy identity, and log hygiene

1. Verify TLS from the public edge to every network hop carrying owner credentials or appeal data. Document any trusted internal termination boundary.
2. Identify the actual reverse proxy/load balancer and the exact source of client identity used for rate limiting.
3. Confirm the engine uses only a trusted, configured proxy chain. Arbitrary client-supplied forwarded headers must not influence peer identity.
4. Test direct and proxied requests in a controlled environment, including spoofed forwarding headers. Confirm the observed peer identity and rate-limit bucket are correct.
5. Redact the owner-key header and sensitive appeal content from edge, proxy, application, tracing, error, analytics, and support logs.
6. Verify log access restrictions, retention, export, and deletion behavior.

**Pass evidence:** sanitized TLS configuration review, trusted-proxy configuration, spoofing test results, and redaction tests across every logging layer.

## 4. Abuse controls and availability

1. Verify per-peer invalid-owner-key throttling and independent authenticated owner queue/decision budgets against the actual deployed configuration.
2. Confirm rate-limit storage, expiry, concurrency behavior, and failure mode. Privileged operations must fail closed if required authorization or rate-limit dependencies are unavailable.
3. Exercise missing, malformed, invalid, revoked, and valid credentials. Confirm unauthenticated traffic cannot consume the authenticated owner's budget.
4. Exercise oversized payloads, slow requests, repeated submissions, unknown cases, duplicate pending appeals, and conflicting decisions.
5. Verify edge and engine timeouts, body-size limits, and monitoring/alert thresholds.
6. Confirm alert routing, on-call ownership, response procedure, and evidence preservation.

**Pass evidence:** sanitized test report, observed rate-limit behavior, alert delivery test, and incident-response owner.

## 5. Privacy, records, and retention

1. Obtain privacy/legal approval for the purpose and lawful basis for collecting appeal statements, reviewer notes, decisions, notices, and audit events.
2. Publish a clear notice covering purpose, access, recipients, retention, user rights, and privacy-contact/escalation route.
3. Define a record-by-record retention schedule, including backups, exports, logs, support systems, and lawful holds.
4. Restrict access to named reviewers and authorized support/privacy personnel. Review access periodically.
5. Verify that appeal statements and reviewer notes are excluded from advertising, profiling, engagement ranking, model training, and unrelated analytics.
6. Test access, correction, export, retention expiry, and deletion/erasure workflows where legally applicable.
7. Assess South African POPIA obligations and any additional jurisdictions relevant to users or processing.

**Pass evidence:** approved privacy notice, retention schedule, data-flow/access map, legal/privacy sign-off, and sanitized lifecycle test results.

## 6. Fair review operations

1. Approve published eligibility rules, submission instructions, expected response times, and decision explanations.
2. Define reviewer guidance for conflicts of interest, evidence handling, urgent threats, child safety, and lawful requests.
3. Establish escalation and second-review routes for process defects or disputed reviewer conduct.
4. Ensure case attribution can be corrected safely and audibly.
5. Confirm that an appeal does not itself restore access; restoration must follow the recorded, case-scoped decision workflow.
6. Test upheld and reversed notices for delivery, accessibility, clarity, and correct account/case association.
7. Define queue ownership, backlog monitoring, reviewer capacity, and absence/continuity arrangements.

**Pass evidence:** approved operating procedure, reviewer training record, escalation contacts, and end-to-end notice tests.

## 7. Release decision

The release owner must confirm all of the following before production promotion:

- [ ] All applicable CI checks pass on the exact release SHA.
- [ ] Independent code review is complete and all review threads are resolved.
- [ ] Owner-secret custody, FORTRESS OIDC provider and CONNECTA relying-party trust boundary are verified.
- [ ] TLS, proxy trust, header redaction, and rate-limit behavior are verified.
- [ ] Monitoring, alerting, incident response, and rollback are ready.
- [ ] Privacy notice, lawful basis, retention, and jurisdictional review are accepted.
- [ ] Fair-review operations and user notices are approved.
- [ ] Independent security review is accepted.
- [ ] Production-readiness evidence contract is satisfied.
- [ ] Explicit production change approval is recorded.

A failed, unknown, or unevidenced item is **OPEN**, not implicitly passed. Do not merge, run a production migration, promote a runtime, alter DNS, or cut over traffic until the required human approvals and release gates are complete.

## 8. Evidence record template

For every checklist item, record:

- Control ID:
- Result: PASS / FAIL / OPEN / NOT APPLICABLE (with rationale)
- Verifier and role:
- Independent reviewer:
- Date/time and timezone:
- Source SHA and runtime/build identity:
- Environment:
- Sanitized evidence reference:
- Finding/remediation:
- Approval reference:

Never include owner keys, passwords, session tokens, raw appeal statements, unnecessary personal information, or unredacted user records in repository evidence.
