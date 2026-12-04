# IZAKHONO CLOUD — local test procedure

This milestone is deliberately local-only. The mock adapter makes no network calls and cannot create paid resources.

From the repository root:

```bash
npx --yes tsx@4.20.3 platform/izakhono-cloud/src/control-plane.test.ts
npx --yes tsc@5.9.2 --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext platform/izakhono-cloud/src/control-plane.ts platform/izakhono-cloud/src/mock-adapter.ts
```

Covered controls:
- tenant/project scope isolation;
- permission enforcement;
- idempotent project and instance creation;
- approved instance profile catalogue;
- instance, vCPU and memory quotas;
- mock lifecycle and operation records;
- explicit destructive-operation confirmation;
- audit records for permitted and denied actions.

Do not configure a real provider adapter or deploy publicly from this test package. That requires a separate reviewed adapter, verified host, secrets injection and explicit cost approval.