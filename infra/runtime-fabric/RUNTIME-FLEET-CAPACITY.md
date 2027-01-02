# Runtime Fleet Capacity Aggregation

**Status:** deterministic aggregation guard implemented; authenticated inventory API is still an external integration dependency.

The signed attestation verifier proves who signed a fresh capacity observation. This module adds a second, independent check: every observation must match an approved binding returned by the authoritative IZAKHONO inventory, and every capacity pool may be counted only once.

## Inventory contract

Inventory is supplied as an Ed25519-signed `izakhono.runtime-inventory-snapshot/v1` envelope. Verify it with `autonomy/runtime-inventory-snapshot.mjs` against a protected trusted-key map before reading its bindings. The snapshot must have a stable inventory ID, monotonically increasing version, issue/expiry timestamps and a fresh signature.\n\nEach authenticated inventory binding must include:
- `bindingId`: immutable approved binding identifier.
- `resourceId`: immutable underlying execution resource identifier.
- `capacityPoolId`: immutable identifier for the allocatable capacity pool. Multiple aliases or logical nodes backed by the same pool must share this identifier.
- `logicalNodeId`: one recognized software NODE identity.
- `ownerApproved: true` and `status: "approved"`.

The inventory API must authenticate the caller, enforce owner authorization and return a consistent snapshot/version. The consuming control plane must persist the highest accepted version per inventory ID and reject version rollback or replay. This repository module verifies signatures and freshness; it does not impersonate the inventory API or maintain replay state.

## Aggregation guarantees

- Inventory is mandatory; evidence cannot authorize its own binding.
- Inventory entries cannot duplicate binding IDs, resource IDs, capacity pool IDs, or logical NODE IDs.
- Exactly one signed observation is required for every approved binding in the snapshot.
- Each signed observation must match all four inventory identity fields.
- Duplicate, missing, unknown, stale, expired, unhealthy, or unapproved evidence fails closed.
- Aggregate slot count must remain a safe integer.
- If one resource exposes several aliases, the inventory must normalize them to one capacityPoolId; duplicate pool IDs are rejected instead of double-counted.

The output is a verified capacity snapshot for the supplied inventory snapshot. It is not a runtime activation, a scheduler execution, or a claim that the target pool is provisioned.

## Next gates

The runtime adapter must fetch the authoritative inventory snapshot, validate its freshness/version, call this aggregator with signed attestations, then pass the resulting totalSlots to the plan-only scheduler. A separate executor must durably acknowledge every start, checkpoint, release and failure before actual slot accounting changes.
