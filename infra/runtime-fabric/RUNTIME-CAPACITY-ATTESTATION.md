# Runtime Capacity Attestation Contract

**Status:** verifier implemented; production trust binding and runtime adapter not yet connected.

## Purpose

The priority scheduler must receive a capacity number only after IZAKHONO Runtime Fabric has authenticated the source, matched it to an owner-approved execution-host binding, and verified that the capacity observation is fresh. CPU count, memory size, repository configuration, CI success, and a logical NODE identity do not independently prove schedulable slots.

## Signed envelope

The adapter supplies:

```json
{
  "payload": {
    "schema": "izakhono.runtime-capacity-attestation/v1",
    "bindingId": "approved-binding-id",
    "resourceId": "owned-execution-resource-id",\n    "capacityPoolId": "unique-allocatable-pool-id",
    "logicalNodeId": "NODE01",
    "ownerApproved": true,
    "healthStatus": "healthy",
    "totalSlots": 50,
    "observedAt": "2027-01-02T14:00:00.000Z",
    "expiresAt": "2027-01-02T14:02:00.000Z"
  },
  "keyId": "runtime-fabric-capacity-key-2027-01",
  "signature": "base64-ed25519-signature"
}
```

The signature is Ed25519 over UTF-8 JSON of the payload with recursively sorted object keys. Arrays retain order. The key ID selects a public key from a protected operator-managed trust store. Never accept a public key supplied by the attestation itself.

## Verification rules

- Schema and logical NODE identity must be recognized.
- Binding, resource, and unique allocatable capacity-pool identifiers must be present.
- The binding must be owner-approved and report healthy.
- Slot count must be a positive safe integer.
- Signature must verify against the configured trusted Ed25519 public key.
- Observation may be at most 15 seconds in the future.
- Default maximum age and validity window are 120 seconds.
- Expired, stale, unsigned, unknown-key, unhealthy, unapproved, or malformed attestations fail closed.
- A verified attestation proves only the reported capacity for its binding and observation window. The adapter must separately enforce per-resource slot limits and aggregate capacity without double-counting shared resources.

## Integration boundary

`autonomy/runtime-capacity-attestation.mjs` implements cryptographic and freshness verification. It deliberately does not discover inventory, establish ownership, create bindings, or contact runtime hosts. Those responsibilities belong to the authenticated IZAKHONO Runtime Fabric adapter.

The priority planner remains plan-only until all of the following exist:
1. Protected trust-store provisioning and key rotation/revocation.
2. Authenticated authoritative inventory lookup and binding match.
3. Fresh signed capacity observations from the approved runtime adapter.
4. Aggregate-capacity accounting that prevents double-counting.
5. An executor that applies start/drain/checkpoint operations and durably acknowledges each result.
6. Persistent audit records and independent health/restore evidence.

Do not promote an attestation directly into public-live status. Do not infer 50 active slots from the 50-slot target manifest. Do not auto-purchase or fall back to an unapproved external provider.
