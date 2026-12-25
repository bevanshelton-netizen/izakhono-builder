# FORTRESS trusted release-evidence authority

This module is an orchestration boundary, not a production key service. It refuses to attest unless all four trusted adapters are supplied:

1. **Evidence resolver** — resolves HOST activation and EDGE route references from authoritative stores. Both records must match the packet's tenant, platform, immutable release ID and digest, and separate execution-host ID. HOST must be ready for trusted finalization but must not claim public-live or promotion. EDGE must identify the exact verified route without public activation.
2. **Owner-approval verifier** — verifies an owner-authorized approval bound to the exact tenant, platform and release digest. A boolean or caller-provided approval claim is insufficient; the adapter must validate the authoritative approval record.
3. **FORTRESS key registry** — returns an active Ed25519 private key for the portfolio-release-evidence purpose and exact tenant/platform scope. The key ID is included in the detached signature envelope and cryptographically bound into the Ed25519 signing input. The registry must enforce key custody, rotation, revocation and authorization outside this module.
4. **Audit sink** — durably records the attestation decision and all evidence/approval references.

All missing adapters, unresolved references, scope mismatches, invalid approval records and missing signing keys fail closed. Successful output is only accepted_for_release_review; public_live and promotion_authorized remain false.

## Production boundary

No production key registry, trusted HOST/EDGE resolver, owner-approval verifier or durable audit adapter is implemented by this change. The module is not deployable as a production authority until those IZAKHONO-owned services are connected and independently tested. Tests use ephemeral Ed25519 keys only. Never use test adapters in a deployed environment.

The existing FileEvidenceVault is a reference file store and its own documentation disclaims production encryption-at-rest and multi-tenant guarantees. It is not silently promoted into a key vault by this integration.

NODE01 remains software-runtime; the execution host is a separate evidence field. This authority does not provision resources, change DNS, activate public routes, spend funds or promote releases.
