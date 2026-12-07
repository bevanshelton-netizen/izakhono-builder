# CONNECTA Appeal Security & Privacy Acceptance

Status: **OPEN — release gate, not a certification**

This checklist applies to the appeal submission and owner review routes:

- `POST /v1/safety/appeals`
- `GET /v1/admin/appeals`
- `PATCH /v1/admin/appeals/:id`

The appeal lifecycle CI suite proves transactional and database behavior. It does not prove production secret handling, transport security, operator identity, privacy compliance or resistance to external attack.

## 1. Owner authorization and secret handling

- [ ] Provision `CONNECTA_OWNER_KEY` through the approved runtime secret manager; never commit it, put it in a client bundle, expose it through a browser-visible configuration endpoint, or include it in support tickets.
- [ ] Use a high-entropy unique key per environment. Document named custodians, access approval, rotation, emergency revocation and replacement procedure.
- [ ] Verify the owner key is sent only by a trusted server-side operator client. Do not embed it in the public CONNECTA web application or browser JavaScript.
- [ ] Verify TLS is enforced at the public edge and that the owner header is redacted from reverse-proxy, application, tracing, error and support logs.
- [ ] Confirm owner endpoints are not exposed through public UI routes or unrestricted cross-origin clients. CORS allow-list entries must be exact trusted origins and must not make the owner key browser-accessible.
- [ ] Verify unauthenticated, invalid-key and revoked-key requests cannot read the queue or decide appeals. Capture sanitized evidence only.

## 2. Abuse resistance and availability

- [ ] Confirm appeal submission limits are effective behind the actual production proxy. Validate the trusted client-IP strategy; do not trust arbitrary forwarded headers.
- [ ] Exercise invalid-password, unknown-case, repeated-pending-appeal and oversized-body paths without disclosing whether an email/account exists.
- [ ] Add monitoring and alerting for repeated failed appeal authentication, owner-key failures, unusual queue reads and decision conflicts.
- [ ] Verify rate-limit storage, expiry and behavior during database or proxy failure. Fail closed for privileged decisions if authorization/rate-limit dependencies fail.
- [ ] Confirm request timeouts and payload limits apply at both edge and engine.

## 3. Appeal data privacy and retention

- [ ] Publish a clear notice explaining why appeal statements and review records are collected, who can access them, how they are used, and how users can raise a privacy concern.
- [ ] Define and approve retention periods for appeal statements, reviewer notes, decision metadata and audit events. Document lawful holds and deletion/erasure exceptions.
- [ ] Provision each named reviewer with an active CONNECTA account and an individual, non-revoked `appeal_reviewers` grant; explicitly grant only `can_read_queue` and/or `can_decide` as required, and verify least privilege plus controlled grant/revocation procedures.
- [ ] Verify read-only reviewers cannot decide appeals, revocation preserves grant history, and regranting creates a new auditable grant row.
- [ ] Verify reviewer bearer sessions are required, shared owner keys alone are rejected, revoked grants are immediately denied, and queue-read/decision audit records use the authenticated account UUID rather than caller-supplied identity.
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

## 6. Individual reviewer identity — explicit blocker

**Status: OPEN — implementation required before production activation.**

The current privileged appeal routes use the shared `CONNECTA_OWNER_KEY`. Queue-read and decision audit events use the fixed actor value `owner`. This authenticates possession of a shared secret but does not identify the individual reviewer.

Track implementation and independent acceptance in [Issue #961](https://github.com/bevanshelton-netizen/izakhono-builder/issues/961).

- [ ] Select and document the approved trusted operator identity provider and server-side trust boundary.
- [ ] Authenticate reviewers individually; do not use a shared key as the reviewer identity.
- [ ] Enforce least-privilege queue-read and decision permissions.
- [ ] Derive immutable reviewer identity from a verified server-side principal; never trust caller-supplied identity headers or request-body fields.
- [ ] Record the verified subject on queue reads, appeal decisions, and the appeal's `reviewer_subject`.
- [ ] Verify per-reviewer revocation, access review, and fail-closed behavior.
- [ ] Test distinct reviewer attribution, impersonation resistance, expired/revoked principals, and insufficient permissions.
- [ ] Obtain independent security review and retain sanitized runtime evidence.

A generic `owner` actor value is not acceptable evidence of individual reviewer accountability. This item must remain OPEN until implemented and independently verified.
