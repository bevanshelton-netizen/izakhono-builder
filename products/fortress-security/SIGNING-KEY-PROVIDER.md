# FORTRESS Ed25519 signing-key provider contract

This module defines a narrow application contract for signing immutable release-evidence digests. It is deliberately separate from `resilience/key-management.mjs`, which manages AES data-key envelopes and is not a signing-key custody system.

## Contract

A provider must implement:
- `getActiveKey(scope)`: return key ID, Ed25519 algorithm, purpose, tenant, platform and active status.
- `sign({keyId, scope, message})`: perform signing inside the provider; never return private key material.
- `getPublicKey({keyId, scope})`: return the scoped public key for verification.
- `rotate({scope, actor, reason})` and `revoke({keyId, scope, actor, reason})`: lifecycle operations.

The adapter binds the key ID into the signed message, checks tenant/platform/purpose/status, validates Ed25519 signature length, and requires a durable audit write before reporting signing, rotation or revocation success. Signing, rotation and revocation require an injected trusted owner-authority verifier that returns an active, authenticated OWNER principal scoped to the exact tenant and platform. The adapter records durable intent before invoking a signing or lifecycle provider operation, then records its outcome. A caller-supplied boolean is not accepted. It rejects caller-supplied private keys and has no API to export them.

## Explicit implementation boundary

This is a provider contract and adapter only. The repository does not yet contain a production HSM/KMS-backed Ed25519 provider, authoritative key registry, owner-authenticated lifecycle endpoint, key custody/backup policy, or production audit adapter. The tests use ephemeral in-memory keys and are contract tests only. No production signing keys are created, loaded, rotated, revoked or deployed by this change.

Production adoption requires a provider with hardware/KMS custody, scoped key policy, dual-control owner approval for lifecycle actions, revocation propagation, durable audit integration, disaster-recovery procedures and independent integration tests against the selected custody service.
