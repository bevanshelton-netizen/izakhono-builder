# FORTRESS trusted release-evidence authority

This module is an orchestration boundary, not a production key service. It refuses to attest unless all four trusted adapters are supplied:

1. **Evidence resolver** — resolves HOST activation and EDGE route references from authoritative stores. Both records must match the packet's tenant, platform, immutable release ID and digest, and separate execution-host ID. HOST must be ready for trusted finalization but must not claim public-live or promotion. EDGE must identify the exact verified route without public activation.
2. **Owner-approval verifier** — verifies an owner-authorized approval bound to the exact tenant, platform and release digest. A boolean or caller-provided approval claim is insufficient; the adapter must validate the authoritative approval record.
3. **FORTRESS key registry** — returns an active Ed25519 private key for the portfolio-release-evidence purpose and exact tenant/platform scope. The key ID is included in the detached signature envelope and cryptographically bound into the Ed25519 signing input. The registry must enforce key custody, rotation, revocation and authorization outside this module.
4. **Audit sink** — durably records the attestation decision and all evidence/approval references. The audit write must commit before the authority returns an attestation.

All missing adapters, unresolved references, scope mismatches, invalid approval records and missing signing keys fail closed. Successful output is only accepted_for_release_review; public_live and promotion_authorized remain false.

## Existing IZAKHONO foundations and their current limits

- `infra/provisioner/fortress_audit_store.py` contains a PostgreSQL-backed audit persistence implementation for Provisioner operations. It is a reuse candidate for the audit adapter, not yet an accepted release-attestation audit service: database-level UPDATE/DELETE prevention, least-privilege roles, tamper-evident integrity controls, tenant-scoped authority APIs and PostgreSQL integration acceptance remain outstanding.
- `products/fortress-identity` provides a D1-backed identity/session issuer, but its current Wrangler database ID is a placeholder. Source code does not establish a configured or deployed identity authority.
- `products/izakhono-jarvis` provides owner-authorized proposals and decisions, but the existing decision record is not yet bound to the exact immutable HOST/EDGE evidence references and release digest required here.
- `resilience/key-management.mjs` defines a provider-neutral AES data-key envelope/rotation adapter. Its current tests use a synthetic in-memory provider; it is not an Ed25519 signing-key registry or production key custody.
- `products/fortress-intelligence/api/evidence-store.ts` is in-memory and explicitly not production persistent storage.

## Production boundary

No production key registry, trusted HOST/EDGE resolver, release-specific owner-approval verifier or connected durable audit adapter is implemented by this change. The module is not deployable as a production authority until those IZAKHONO-owned services are connected and independently tested. Tests use ephemeral Ed25519 keys only. Never use test adapters in a deployed environment.

The existing FileEvidenceVault is a reference file store and its own documentation disclaims production encryption-at-rest and multi-tenant guarantees. It is not silently promoted into a key vault by this integration.

NODE01 remains software-runtime; the execution host is a separate evidence field. This authority does not provision resources, change DNS, activate public routes, spend funds or promote releases.
