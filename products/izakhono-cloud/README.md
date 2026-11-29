# IZAKHONO CLOUD — Resource Foundation V1

**Status:** Initial source foundation; not deployed and not connected to a provider.

This package introduces:
- shared cloud resource and instance specification types;
- instance input validation;
- an explicit resource lifecycle transition guard;
- a read-only provider adapter interface;
- bounded, cursor-aware read-only inventory pagination;
- tenant/project-scoped provider-resource matching (cross-tenant bindings remain unmanaged);
- provider inventory normalization against known IZAKHONO resource bindings;
- a deterministic dry-run planner;
- complete resource metadata validation and focused regression tests for pagination, cursor loops and tenant isolation.

## Safety boundary

V1 intentionally has no provider mutation method and no provider credentials. Inventory is read-only by contract. The dry-run planner reports blockers and never calls a provider. It is not a capacity reservation, price quote, approval or provisioning action.

## Test

From the repository root:

```bash
npx --yes tsx@4.20.3 products/izakhono-cloud/src/resource-contract.test.ts
npx --yes tsx@4.20.3 products/izakhono-cloud/src/authorization.test.ts
```

These contract tests run in the IZAKHONO CLOUD Resource Foundation CI workflow. The authorization module remains a policy contract; it does not authenticate tokens.


## Control plane contracts

The V1 control-plane contract layer defines tenant/project/membership records, upstream identity trust requirements, typed asynchronous jobs, idempotency resolution, append-only audit event shape, quota decisions, versioned policy decisions, cost-estimate references and approval records.

These are domain contracts and pure decision helpers only. They do not create a database, authenticate tokens, enqueue work, persist audit evidence, calculate live supplier prices, approve spending, or call provider APIs. Job payloads are references to typed work; arbitrary shell commands are not supported. Any future persistence/API implementation must enforce tenant and project scope at the data-access boundary and preserve audit immutability.

The control-plane tests cover job lifecycle and attempt limits, idempotency replay/conflict isolation, stale quota rejection, audit validation and approval-required policy records.


## Relationship to the existing SUPER CLOUD platform

The repository already contains `products/izakhono-super-cloud`, including an engine fabric and a prototype control-plane runtime. IZAKHONO CLOUD must not become a second independent cloud runtime or duplicate tenant database.

Current direction: IZAKHONO CLOUD is the customer-facing product and shared contract layer; IZAKHONO SUPER CLOUD is the internal control-plane/engine implementation. FORTRESS provides the trusted identity and security boundary, while IZAKHONO HOST remains a managed hosting product consuming cloud capacity.

The existing SUPER CLOUD server is a prototype: it uses JSON-file state and a single global admin token, lacks tenant/project-scoped route authorization, and its promote handler currently writes health/rollback flags without proving real checks. Do not expose it as a production customer control plane until those issues are resolved.

See [EXISTING-SUPER-CLOUD-INTEGRATION-AUDIT-V1.md](./EXISTING-SUPER-CLOUD-INTEGRATION-AUDIT-V1.md) for the source review, integration boundary and remediation sequence.

Persistence and API trust-boundary design is documented in [CONTROL-PLANE-PERSISTENCE-API-DESIGN-V1.md](./CONTROL-PLANE-PERSISTENCE-API-DESIGN-V1.md). It selects the existing SUPER CLOUD PostgreSQL service as the intended authoritative store, subject to runtime verification, and specifies FORTRESS verification, tenant-scoped authorization, durable jobs, idempotency, quotas, approvals and append-only audit requirements. It does not apply migrations or connect to a live database.


## FORTRESS identity integration

A fail-closed HTTPS introspection adapter and offline regression tests now exist in the SUPER CLOUD control-plane package. The adapter verifies the FORTRESS session response but deliberately does not map FORTRESS security roles into CLOUD permissions or grant tenant/project membership. It is not yet connected to customer-facing routes.

See [FORTRESS-IDENTITY-INTEGRATION-CONTRACT-V1.md](./FORTRESS-IDENTITY-INTEGRATION-CONTRACT-V1.md) for the verified trust boundary and remaining integration gates.

## Current SUPER CLOUD safety changes

The prototype control plane now defaults to read-only mode. All mutating HTTP methods return `503 CONTROL_PLANE_MUTATIONS_DISABLED` unless the explicit development environment flag is set. Request JSON parsing is bounded to 64 KiB, requires `application/json`, and rejects malformed/non-object payloads. State-file reads no longer treat corruption or permission errors as an empty database. These protections do not make the JSON-file prototype production-ready; PostgreSQL persistence and tenant-aware authorization remain mandatory.
