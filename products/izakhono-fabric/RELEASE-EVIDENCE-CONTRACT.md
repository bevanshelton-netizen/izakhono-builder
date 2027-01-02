# Shared portfolio release-evidence contract v1

## Purpose

This contract binds a single immutable release to the same tenant and platform across HOST and EDGE. It is an evidence hand-off format, not a deployment engine and not a production-live switch.

## Required binding

- `tenant_id` and `platform_id`: mandatory scope keys; consumers must compare them with their authenticated tenant/platform context.
- `node`: NODE01 must remain `software-runtime`. It is a logical software identity.
- `execution_host`: a separately identified physical, virtual or container-platform execution target.
- `release`: immutable release ID and SHA-256 digest.
- `host`: reference to a HOST Activation Director decision that is ready for trusted finalization, but still has `public_live:false` and `promotion_authorized:false`.
- `edge`: references to tenant-scoped zone and route evidence. The route must be verified while `public_activation:false`.
- A separate Ed25519 attestation envelope, issued by FORTRESS over the canonical packet payload, is supplied to the verifier alongside the packet; it is not an untrusted field inside the packet.

## Trust boundary

The contract library validates structure, expiry, tenant/platform scope and the FORTRESS signature. It does not independently fetch or validate the underlying HOST or EDGE evidence references. The trusted FORTRESS verifier must resolve those references, verify their provenance and signatures, confirm that both describe the same release digest and execution-host binding, and enforce the relevant owner approvals before issuing its attestation.

The FORTRESS public key must come from the trusted key registry, not from the packet itself or a caller-controlled request. A valid packet is accepted for release review only. This library always returns `public_live:false` and `promotion_authorized:false`; a separate trusted release authority is required for any promotion.

## Safety properties

- Cross-tenant and cross-platform reuse is rejected when expected scope is supplied.
- Altering any signed packet field invalidates its digest/signature.
- NODE01 cannot be relabelled as a physical machine or a generic legacy software type.
- HOST activation evidence cannot silently imply public activation.
- EDGE route verification cannot silently imply traffic cutover.
- Packets expire and are limited to a maximum 24-hour validity window.
- No DNS, runtime, customer traffic, purchase or production configuration is changed by this contract.

## Example

The packet contains stable evidence references rather than copying provider credentials or customer data. The FORTRESS verifier resolves the references internally, builds the complete packet, signs it, and sends it to the release-review consumer. Consumers must supply their expected tenant and platform scope when verifying.
