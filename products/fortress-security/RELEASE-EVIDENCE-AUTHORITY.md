# FORTRESS trusted release-evidence authority

This module is an orchestration boundary, not a production key service. It refuses to attest unless all four trusted adapters are supplied:

1. **Evidence resolver** — resolves HOST activation and EDGE route references from authoritative stores. Both records must match the packet's tenant, platform, immutable release ID and digest, and separate execution-host ID. HOST must be ready for trusted finalization but must not claim public-live or promotion. EDGE must identify the exact verified route without public activation.
2. **Release-specific owner-approval verifier** — implements `verifyAndClaim`, atomically validates and claims an authoritative JARVIS/FORTRESS decision bound to the exact tenant, platform, release ID and digest, execution-host ID, HOST evidence reference and canonical digest, EDGE evidence reference and canonical digest, authenticated approver, immutable approval/decision ID, and unexpired approval. The packet digest is supplied as the idempotency key. The adapter must make retries for the same attestation idempotent while preventing the same approval from authorizing a different packet. Approval expiry must not exceed packet expiry. A boolean or caller-provided approval claim is insufficient.
3. **FORTRESS signing service** — exposes the signReleaseDigest adapter contract from signing-key-provider.mjs. It accepts the packet digest and authenticated approver identity, verifies active OWNER authority for the exact tenant/platform, signs inside the provider, binds the key ID into the Ed25519 signing input, and writes durable intent/outcome audit events. The authority never receives or exports private key material.
4. **Audit sink** — durably records the attestation decision and all evidence/approval references. The audit write must commit before the authority returns an attestation.

All missing adapters, unresolved references, scope mismatches, altered evidence references/digests, expired approvals, replayed or conflicting approval claims, invalid signer responses and missing audit writes fail closed. If the final attestation audit write fails after signing, the authority returns no attestation; the signer’s own intent/outcome audit is still required for reconciliation. Successful output is only accepted_for_release_review; public_live and promotion_authorized remain false.

## Existing IZAKHONO foundations and their current limits

- infra/provisioner/fortress_audit_store.py contains a PostgreSQL-backed audit persistence implementation for Provisioner operations. It is a reuse candidate for the audit adapter, not yet an accepted release-attestation audit service: database-level UPDATE/DELETE prevention, least-privilege roles, tamper-evident integrity controls, tenant-scoped authority APIs and PostgreSQL integration acceptance remain outstanding.
- products/fortress-identity provides a D1-backed identity/session issuer, but its current Wrangler database ID is a placeholder. Source code does not establish a configured or deployed identity authority.
- products/izakhono-jarvis provides generic owner-authorized proposals and decisions. The existing schema does not yet persist the complete release-specific binding required by this authority; a dedicated approval record/adapter and atomic decision workflow remain necessary.
- products/fortress-security/signing-key-provider.mjs defines a provider contract and adapter, not a production HSM/KMS provider or authoritative key registry. Its tests use ephemeral in-memory Ed25519 keys only.
- resilience/key-management.mjs defines a provider-neutral AES data-key envelope/rotation adapter. It is not an Ed25519 signing-key registry or production key custody.
- products/fortress-intelligence/api/evidence-store.ts is in-memory and explicitly not production persistent storage.

## Production boundary

No production key provider, trusted HOST/EDGE resolver, release-specific owner-approval verifier or connected durable audit adapter is implemented by this change. The module is not deployable as a production authority until those IZAKHONO-owned services are connected and independently tested. Tests use ephemeral Ed25519 keys only. Never use test adapters in a deployed environment.

The existing FileEvidenceVault is a reference file store and its own documentation disclaims production encryption-at-rest and multi-tenant guarantees. It is not silently promoted into a key vault by this integration.

NODE01 remains software-runtime; the execution host is a separate evidence field. This authority does not provision resources, change DNS, activate public routes, spend funds or promote releases.
