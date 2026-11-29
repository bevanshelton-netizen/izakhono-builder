# IZAKHONO CLOUD — Resource Foundation V1

**Status:** Initial source foundation; not deployed and not connected to a provider.

This package introduces:
- shared cloud resource and instance specification types;
- instance input validation;
- an explicit resource lifecycle transition guard;
- a read-only provider adapter interface;
- bounded, cursor-aware read-only inventory pagination;\n- tenant/project-scoped provider-resource matching (cross-tenant bindings remain unmanaged);\n- provider inventory normalization against known IZAKHONO resource bindings;
- a deterministic dry-run planner;
- complete resource metadata validation and focused regression tests for pagination, cursor loops and tenant isolation.

## Safety boundary

V1 intentionally has no provider mutation method and no provider credentials. Inventory is read-only by contract. The dry-run planner reports blockers and never calls a provider. It is not a capacity reservation, price quote, approval or provisioning action.

## Test

From the repository root:

```bash
npx --yes tsx@4.20.3 products/izakhono-cloud/src/resource-contract.test.ts
```

This command is documented but has not been executed as part of the GitHub source commit.
