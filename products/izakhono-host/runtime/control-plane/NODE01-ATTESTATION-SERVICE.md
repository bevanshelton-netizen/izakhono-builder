# NODE01 owner-issued attestation service

This module supplies the cryptographic verification layer only. It is not a production endpoint.

## Contract
- Challenge issuance requires an injected owner-authorization decision scoped to the requested logical node.
- Every challenge binds one node, workload, environment and immutable SHA-256 release digest.
- A 256-bit random nonce is issued with a maximum 60-second lifetime.
- The node signs the canonical statement with its private Ed25519 key; the control plane loads the matching active public key scoped to that exact node and key ID.
- Signatures require canonical padded Base64 and exactly 64 decoded bytes.
- Signature verification occurs before attempting nonce consumption.
- Nonce consumption and attestation persistence MUST be one durable atomic database transaction / compare-and-set. Concurrent submissions may both verify cryptographically, but only one may commit.
- No private key is stored or handled by this service.

## Required durable store methods
- createChallenge(record), with unique challenge ID and nonce constraints.
- getChallenge({challengeId}).
- getActiveNodeKey({nodeId,keyId}), returning only an active Ed25519 public key for that node.
- consumeChallengeAndRecordAttestation({challengeId,nonce,consumedAt,attestation}), implemented as one transaction: update only where used_at IS NULL and expires_at > consumedAt, then insert evidence in the same transaction; return true only if exactly one row was consumed and evidence committed.

The tests use an in-memory adapter for deterministic unit testing only. It is not a production replay store.

## Not production-connected
No HTTP route, identity adapter, public-key enrollment, database adapter/migration, secret provisioning, or runtime enrollment is wired by this change. Do not expose this service until those components are implemented and independently reviewed.
