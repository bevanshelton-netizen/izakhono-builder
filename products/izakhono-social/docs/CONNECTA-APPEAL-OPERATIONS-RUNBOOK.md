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

## 1. Owner identity and secret custody

1. Identify the approved runtime secret manager and its accountable custodians.
2. Generate a unique, high-entropy owner key inside the approved secret-management process. Do not paste it into ChatGPT, tickets, source control, shell history, screenshots, or evidence.
3. Provision the key only to the trusted server-side operator runtime. Use separate values for development, staging, and production.
4. Verify that no browser bundle, public configuration endpoint, source map, client-side request, or public UI contains the key.
5. Record the secret reference/version identifier, custodian, approval, creation date, rotation interval, and emergency revocation owner—not the secret value.
6. Demonstrate rotation and revocation in a non-production environment. Confirm the old key is rejected and the replacement works.
7. Verify that missing, invalid, and revoked keys cannot read the queue or decide appeals.

**Pass evidence:** sanitized secret-manager policy/reference, access-control review, client-bundle inspection result, and redacted positive/negative authorization test results.

## 2. Trusted operator access

1. Identify each person authorized to review appeals and the business reason for access.
2. Provision each reviewer as an individual active CONNECTA account. Appeal review requires that account's normal bearer session plus a server-side, non-revoked row in `appeal_reviewers`. A shared owner key alone does not authorize appeal queue reads or decisions.
3. Grant only the required appeal-review permissions: `can_read_queue` and/or `can_decide`. Each permission must be explicitly selected. The grant is account-scoped and does not confer unrelated owner or platform-administrator permissions.
4. Record the named grantor and a meaningful grant reason in `appeal_reviewers`. Grant/revoke changes must be performed through the approved restricted database-administration process; never expose a public grant endpoint.
5. Revoke a reviewer by setting `revoked_at`, `revoked_by`, and a non-empty `revocation_reason` on the active grant row. Preserve the row as an access-history record. A later regrant must create a new row with a new grant reason and explicitly selected permissions. Also revoke the person's CONNECTA sessions when their account access ends.
6. Confirm queue-read audit events, appeal reviewer_subject, moderation-case reviewer_subject, and decision audit events identify the authenticated account UUID. Verify read-only reviewers cannot decide appeals. Client-supplied identity headers or request-body fields must have no effect.
7. Restrict access to the administrative routes at the network/identity layer where supported. Verify exact CORS allow-list entries and ensure the public web client cannot access reviewer credentials.
8. Test joiner, mover, leaver, access-review, and emergency-disable procedures, including immediate rejection after reviewer-grant revocation.

**Pass evidence:** approved reviewer roster, grant/revocation records, access review, and sanitized tests proving distinct reviewers produce distinct audit identities.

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
- [ ] Owner-secret custody and trusted operator access are verified.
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
