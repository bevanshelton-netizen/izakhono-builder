# NODE01 Independent Attestation Protocol — Design Gate

Status: DESIGN ONLY — NOT IMPLEMENTED OR ENABLED  
Applies to: IZAKHONO ONE node-control plane  
Decision: deployment and workload authorization remain fail-closed until every gate below is implemented and independently tested.

## 1. Security objective

A node bearer token proves only possession of a configured credential. It does not prove that the node is running an approved workload, that its release matches the requested revision, that health probes passed, or that its security posture is acceptable.

The control plane must verify cryptographic evidence against a public key registered through an authenticated owner-controlled process. A node's own JSON fields, timestamps, health labels, revision strings, or bearer token are never sufficient attestation.

## 2. Identity and key enrollment

- Each logical node ID is bound to one Ed25519 public key (or an explicitly approved certificate chain) through an owner-authenticated enrollment operation.
- Enrollment records the public key fingerprint, key ID, algorithm, activation time, status, and rotation/revocation history.
- Public keys are trust anchors only after owner approval. A node must not be allowed to replace its own registered key.
- Private keys remain on the node and are never sent to the control plane, logged, stored in task payloads, or committed to source control.
- Key rotation requires an owner-authorized overlap window and an auditable revocation of the prior key.

## 3. Challenge protocol

1. An authenticated node requests a challenge for its registered node ID and intended workload.
2. The control plane creates a cryptographically random nonce (at least 256 bits) and persists a challenge record with node ID, workload ID, requested release digest, issue time, expiry, and unused state.
3. Challenge lifetime is at most 60 seconds. Challenges are single-use and bound to one node, workload, and release digest.
4. The node signs the canonical attestation statement with its registered private key.
5. The verifier atomically consumes the challenge only if it is unused, unexpired, and all bindings match. A failed verification must not consume a valid challenge unless policy explicitly records it as rejected; concurrent submissions must never both succeed.

## 4. Signed statement

The signed payload must use a versioned, deterministic canonical encoding and include all of:

- protocol version and signing algorithm;
- logical node ID and registered key ID;
- challenge ID and nonce;
- workload/service identity and environment;
- immutable release/artifact digest (not a mutable tag);
- runtime identity and measured runtime version;
- health probe result, probe-set version, and probe timestamp;
- security posture result and evidence-set version;
- statement creation time and expiry.

The verifier rejects unknown protocol versions, duplicate or missing fields, non-canonical encodings, invalid signatures, mismatched node/workload/release bindings, future timestamps outside a small clock-skew allowance, expired evidence, and unsupported algorithms.

## 5. Independent evidence requirements

A valid signature proves that the enrolled key signed a statement; it does not make false measurements true. Production readiness additionally requires:

- health evidence from a control-plane-owned probe or independently trusted probe agent;
- security evidence from a separately trusted measurement path;
- release digest compared with the approved immutable artifact manifest;
- fresh evidence with bounded age;
- policy checks for environment, workload, capabilities, and revocation state.

Node-reported measurements remain claims unless corroborated by the independent evidence sources above.

## 6. Durable replay prevention and atomicity

The challenge store must enforce a unique challenge ID and one-time consumption transactionally. An in-process Map, process memory, cache without durable atomic compare-and-set, or client-supplied nonce is not acceptable for production.

The same durable transaction boundary must record:
- challenge consumption;
- verified attestation evidence and its digest;
- node readiness/revision state transition;
- append-only audit event or transactional outbox event.

If any part fails, the transaction rolls back. If the storage platform cannot provide this transaction, readiness and deployment remain blocked and the system must expose an explicit degraded state. Sequential state-upsert plus event-insert is not atomic.

## 7. Authorization outcomes

- Missing, stale, replayed, invalid, revoked, mismatched, or uncorroborated evidence: deny; do not mark ready.
- Valid identity signature but missing independent health/security evidence: identity verified only; not deployment-ready.
- Fully verified evidence and approved release digest: eligible for a separate policy decision; never auto-deploy solely because attestation passed.
- Deployment verification is recorded only after an independent post-deployment measurement confirms the running release digest and required probes.

## 8. Required persistence contract

Before implementation, inspect and approve the actual Supabase schema, row-level security, indexes, and RPC conventions. The durable contract needs equivalent records for:

- node identity/key enrollment and revocation;
- challenge lifecycle with unique nonce/challenge ID and atomic consume;
- attestation evidence and verification outcome;
- append-only node audit events;
- a transaction/RPC or transactional outbox that couples state transitions and audit evidence.

No table, column, RLS policy, RPC, or migration is implied by this design note. Do not apply schema changes without a separate reviewed migration.

## 9. Mandatory negative tests

- expired challenge;
- replayed challenge, including concurrent replay;
- wrong signing key and revoked key;
- tampered payload and non-canonical payload;
- wrong node, workload, environment, or release digest;
- stale or future-dated evidence;
- missing health or security corroboration;
- duplicate enrollment and unauthorized key rotation;
- challenge-store read/write/consume failure;
- state-write or audit/outbox failure;
- process restart between challenge issue and verification;
- post-deployment digest mismatch.

## 10. Current implementation boundary

The current IZAKHONO ONE implementation deliberately treats node bearer heartbeats as identity-only, resets health/security/revision to unknown, denies workload authorization without independent evidence, and returns `independent_node_attestation_required` for deployment verification.

This document does not change runtime behavior. Do not remove those fail-closed gates until the durable challenge store, cryptographic verifier, independent measurement sources, atomic audit persistence, and full negative test suite are implemented and reviewed.

## 11. Acceptance criteria

A future implementation may be considered for production review only when:
1. key enrollment and revocation are owner-controlled and durable;
2. challenges are unpredictable, bound, short-lived, single-use, and durably consumed;
3. signatures are verified against the enrolled key and canonical statement;
4. health, security, and release evidence are independently corroborated;
5. state, evidence, challenge consumption, and audit are atomic or use a proven transactional outbox;
6. all negative tests pass, including concurrency and restart cases;
7. the complete CI suite passes on the exact proposed commit;
8. a separate owner-approved deployment review is completed.

No production deployment or readiness claim is authorized by this design.

## 9. Verification-core implementation status

A fail-closed Ed25519 verification core now exists in `services/node-attestation.mjs`, with tests in `test-node-attestation.mjs`. It:
- creates 256-bit one-time nonces with a maximum 60-second lifetime;
- binds signed statements to challenge ID, nonce, node, workload, environment, immutable SHA-256 release digest and exact expiry;
- canonicalizes JSON keys deterministically before signature verification;
- rejects invalid key type, signature encoding, signature, timestamps, expired/consumed challenges and binding mismatches;
- requires an injected independent evidence verifier to affirm both health and security;
- requires a durable store with an atomic `commitVerifiedAttestation` operation, otherwise fails closed.

This is a tested verification core only. It is not yet connected to HTTP routes or a durable Supabase attestation store. The live schema has no attestation key/challenge/evidence tables or corresponding RPCs. No node can become READY from this module until owner key enrollment, durable challenge persistence, independent evidence verification and the atomic database commit are implemented and deployed under separate review.


## 12. Durable Supabase persistence proposal — implemented in source, not applied

Live metadata inspection confirmed the existing `one.node_registry` and `one.node_events` structures and their relevant columns. A new SQL proposal is available at `database-proposals/node-attestation-persistence.sql`. It proposes:
- owner-mediated Ed25519 key enrollment, rotation and revocation records;
- unique, expiring, single-use challenge records;
- append-only attestation evidence with statement and evidence digests;
- atomic challenge consumption, evidence insertion, node readiness/evidence flags and audit event insertion;
- service-role-only RPC execution and no anon/authenticated table access.

The proposal adds two explicit evidence booleans to `one.node_registry` because the current workload gate consumes those flags. The key-management RPCs are application-owner-authorized operations; service-role-only SQL grants are not a substitute for owner authentication in the API. The SQL has not been applied, reviewed as a migration, or tested against a migrated database.

A Supabase RPC adapter now exists in `services/supabase-node-attestation-store.mjs`, with tests in `test-supabase-node-attestation-store.mjs`. It implements durable challenge creation/read, active-key lookup, owner key lifecycle RPC calls, and atomic verified-attestation commit. The adapter is not wired into production routes and cannot work until the proposal is reviewed and applied.

## 13. Remaining gates

- Independent health, security and approved-release evidence providers must be implemented and tested; node-supplied claims alone remain insufficient.
- Owner-authenticated key enrollment/rotation/revocation HTTP routes and durable adapter integration remain to be built and reviewed.
- Challenge and attestation HTTP routes must remain disabled until the migration and independent evidence provider are available.
- Add integration tests against a migrated disposable database for concurrency/replay, rollback, key revocation, restart, expiry and atomic audit behavior.
- Keep workload authorization and deployment verification fail-closed until all gates pass and a separate owner-approved release review is completed.
