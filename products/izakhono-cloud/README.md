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

These commands are documented but have not been executed as part of the GitHub source commits. The authorization module is a policy contract only: it does not authenticate tokens or replace a trusted FORTRESS/identity verifier.


## Control plane contracts

The V1 control-plane contract layer defines tenant/project/membership records, upstream identity trust requirements, typed asynchronous jobs, idempotency resolution, append-only audit event shape, quota decisions, versioned policy decisions, cost-estimate references and approval records.

These are domain contracts and pure decision helpers only. They do not create a database, authenticate tokens, enqueue work, persist audit evidence, calculate live supplier prices, approve spending, or call provider APIs. Job payloads are references to typed work; arbitrary shell commands are not supported. Any future persistence/API implementation must enforce tenant and project scope at the data-access boundary and preserve audit immutability.

The control-plane tests cover job lifecycle and attempt limits, idempotency replay/conflict isolation, stale quota rejection, audit validation and approval-required policy records.
