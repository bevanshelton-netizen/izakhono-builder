# Young Entrepreneurs service adapter contract

Status: implementation boundary for the first supervised completion workflow. No production adapter or runtime is claimed.

## Trust requirements

The application service accepts adapters only from server-side composition. The membership lookup must return its authoritative database membership UUID as `id`; audit writes use that membership ID because `iye.audit_events.actor_membership_id` references `iye.adult_memberships.id`. Browser code must never supply an adapter, identity result, membership, guardian link, cohort assignment, enrolment, consent record, lesson publication state, points value, or audit identity.

### FORTRESS adapter

`authenticateFortress(request)` must:

- Validate the accepted FORTRESS token signature, issuer, audience, tenant and lifetime.
- Introspect the live session with the FORTRESS authority on every protected request.
- Reject expired, revoked, suspended or otherwise inactive principals.
- Return only a verified `{ id, active: true }` principal, or null.
- Throw on an unavailable authority so the application returns 503. It must never fall back to a cached browser role or local session.

The actual deployed service-binding name, request/response protocol, and environment binding have not yet been verified. Do not invent these values.

### Programme data adapters

`loadMembershipContext({ principalId, programmeId })` must load one active membership for the authenticated principal and programme. It returns an active membership, role, guardian links, cohort staff assignments (including current cohort status), learner enrolments, and effective consent from authoritative records. It must map persisted consent types to the policy vocabulary exactly:

- `programme_participation`
- `data_processing`
- `portfolio_storage`
- `media_publication`

Programme learner access requires both participation and data-processing consent. Portfolio and media operations require their separate purpose-specific consent. The adapter must return the consent history with ISO-8601 `recordedAt` timestamps, or return exactly one authoritative effective record per purpose. If history is returned, the policy selects the latest decision and fails closed on missing/ambiguous timestamps. A prior grant must never override a later denial or withdrawal.

`loadLearner({ programmeId, learnerId })` must constrain both identifiers in the database query and return only the minimum learner attributes needed for the operation.

`loadLesson({ programmeId, lessonId, ageBand })` must return only an immutable published lesson version for that programme and age band. Draft, withdrawn, or mismatched lessons return null.

### Transaction adapter

`transaction(work)` must use one real database transaction. It supplies:

- `recordCompletionOnce(input)`: insert or resolve the same completion by both idempotency key and learner/lesson/version uniqueness. A retry must return `created: false`; conflicting reuse of a key for different input must fail with a conflict.
- `awardCompletionPointsOnce(input)`: append one server-calculated points-ledger event keyed uniquely to the completion. Never accept a points amount from the browser. Return the resulting total only after commit-safe calculation.
- `appendAuditEvent(input)`: append the completion audit event in the same transaction.

If the completion, points ledger, or audit write fails, the transaction must roll back all three. The database must enforce uniqueness; application-only checks are insufficient under concurrent requests.

## Completion endpoint behaviour

The current service function is `recordLessonCompletion(request, route, adapters)`. It:

1. Requires a valid idempotency key and bounded JSON evidence.
2. Resolves a live FORTRESS adult session and active programme membership.
3. Loads the learner and published lesson in programme scope.
4. Requires active educator/facilitator assignment, active learner enrolment, and current programme consents.
5. Requires the authenticated educator/facilitator to explicitly attest that the activity was supervised, records that attestation with the evidence, and writes completion, server-side points, and audit in one transaction.
6. Returns no birth date, guardian details, or unnecessary learner profile data.

The function is not yet mounted on a deployed HTTP router. Route composition, CSRF/origin enforcement for cookie-authenticated writes, rate limiting, and a concrete trusted database adapter remain release blockers.

## Release gate

Do not apply the SQL migration or claim a working application until the actual IZAKHONO database and FORTRESS adapters are verified, RLS and least-privilege grants are implemented, concurrency/idempotency tests execute against a disposable PostgreSQL database, audit rollback is demonstrated, and backup/restore evidence is recorded.
