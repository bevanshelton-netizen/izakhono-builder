# CONNECTA Release Hardening Plan

Status: engineering plan derived from a read-only review of the live CONNECTA Edge Function and database schema. This document does not certify production readiness and does not change production.

## Release gates

### 1. End-to-end private messaging

The current `public.connecta_messages` schema stores message content in a `body text` column. Do not claim end-to-end encryption.

Implement a versioned client-side encryption protocol before enabling E2EE:
- Generate identity and conversation keys on the client using a reviewed cryptographic library and platform cryptographic APIs.
- Store only ciphertext and required protocol metadata server-side; never send plaintext message bodies to the Edge Function.
- Define multi-device key distribution, device revocation, key rotation, backup/recovery and lost-device flows.
- Use authenticated encryption with unique nonces and bind conversation/message identifiers as associated data.
- Design attachment encryption separately, including encrypted metadata and key wrapping.
- Keep legacy plaintext history explicitly labelled; do not silently migrate or imply it became E2EE.
- Add interoperability, tamper, replay, downgrade, device-loss and cross-account isolation tests.
- Obtain independent cryptographic review before describing the feature as end-to-end encrypted.

### 2. Moderation, reports and appeals

The current report table records a state, but the inspected API routes did not expose a complete moderator workflow. Add:
- A role-protected moderation queue with least-privilege access.
- Durable decision history (actor, action, reason, timestamp, target and evidence references).
- Separate outcomes for allow, restrict, remove, temporary suspension and account suspension.
- Notice to affected members and a clear appeal submission/status route.
- Escalation for urgent safety cases and documented response targets.
- A rule that ambiguous text-pattern matches create review cases rather than automatically disabling an account.
- Audit logging for moderator reads and actions; do not expose private-message plaintext to moderators if E2EE is implemented.

### 3. Abuse controls

Add server-enforced, atomic rate limits for message sends, reports, likes, follows, bookmarks, conversation creation, search and invite redemption. Apply limits by authenticated account and, where appropriate, trusted edge-derived network buckets. Return consistent retry guidance. Test concurrent requests to ensure limits cannot be bypassed by count-then-insert races.

### 4. Atomic invite redemption

The live schema has a unique key on `(invite_id, account_id)`, but that alone does not atomically enforce `use_count < max_uses`. Move validation, redemption insert and counter increment into one database transaction/function:
- Lock the invite row (or use one conditional update with a returning result).
- Check active status and expiry in the same transaction.
- Enforce capacity atomically.
- Insert the redemption and increment usage only if all checks pass.
- Treat duplicate redemption as a deterministic idempotent result.
- Add concurrent redemption tests at and above capacity.

### 5. Direct conversation integrity

The membership table has a unique `(conversation_id, account_id)` key, but the conversation schema has no canonical participant-pair key. For direct conversations:
- Canonicalize the two account IDs in sorted order.
- Enforce one active direct conversation per canonical pair using a database uniqueness strategy.
- Create conversation and memberships transactionally.
- Test simultaneous create requests from both participants.
- Preserve group conversations as a separate conversation kind.

### 6. Social graph and content validation

- Validate that repost targets exist and are eligible for reposting before insertion.
- Validate quote/reply targets and visibility rules server-side.
- Escape or safely parameterize user search terms before constructing PostgREST filters.
- Add dedicated limits and abuse tests to reaction and follow toggles.

### 7. Browser session and CORS

The inspected Edge Function used a wildcard CORS origin and an HttpOnly, Secure, SameSite=Lax session cookie. Confirm the actual CONNECTA frontend origin and deployment topology before changing this:
- For credentialed cross-origin requests, use an explicit allowlist, not wildcard origin.
- Set `Access-Control-Allow-Credentials: true` only with explicit allowed origins.
- Verify cookie SameSite/domain/path settings against the actual same-site or cross-site topology.
- Test preflight, register, login, refresh, logout and session revocation in real mobile and desktop browsers.
- Never broaden CORS or cookie scope merely to make a failing test pass.

## Required release evidence

A release candidate must include:
1. Migration review and rollback plan.
2. Unit and integration tests for every gate above.
3. Authorization tests proving one account cannot read another account's conversations, messages, reports or moderation records.
4. Concurrency tests for invite redemption, direct conversation creation and rate limits.
5. Browser tests against the real production frontend origin.
6. Security review of cryptographic design and moderator permissions.
7. A deployment record showing the exact commit, migration versions, function versions and successful health checks.

## Current evidence and boundaries

- CONNECTA Edge Function `connecta-external` was observed active in the linked Supabase project during the read-only review.
- CONNECTA core tables inspected had RLS enabled and no direct anon/authenticated table grants; Edge Function service-role access still requires route-level authorization tests.
- `connecta_messages.body` is plaintext text storage in the inspected schema.
- No CONNECTA database triggers were returned by the inspected trigger query.
- The live NODE01 registry record identifies NODE01 as an IZAKHONO software runtime with no laptop dependency; this does not imply arbitrary shell execution or that every deployment target is active.
- No production schema, permissions, function deployment or user data was modified as part of this review.

Do not mark CONNECTA public-launch ready until the required release evidence is attached and reviewed.
