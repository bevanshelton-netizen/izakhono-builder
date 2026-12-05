# Control Centre — autonomy and approval matrix

| Operation | Default mode | Approval rule |
|---|---|---|
| Inventory, health, logs, diagnostics | L0 Observe | No approval for read-only scoped access |
| Draft deployment plan or configuration diff | L1 Recommend | No mutation |
| Deploy to isolated test environment | L2 Approved execution | Approve target and release |
| Production deployment | L2 Approved execution | Explicit release, target and rollback approval |
| Restart a non-critical service | L2; L3 only by runbook | Pre-authorised service allowlist and health gate for L3 |
| Remove unhealthy node from traffic | L4 only if pre-authorised | Fresh independent health evidence and audit |
| Provision or resize paid compute | L2 | Explicit provider, region, size and maximum cost |
| DNS delegation or production record change | L2 | Explicit zone, record diff and rollback |
| Database migration | L2 | Backup, compatibility check and explicit approval |
| Destructive data operation / restore overwrite | Blocked by default | Separate explicit approval and verified recovery point |
| Secret read/export | Prohibited | Never expose secret values to agents or UI |
| Secret rotation | L2 | Explicit target and dependent-service rollout plan |
| Payment live-mode activation or real money movement | Blocked by default | Separate business, provider and compliance gates |

## Required evidence for completion

A job is complete only when the intended state is verified on the actual target. Record:

- immutable operation ID and idempotency key;
- requester and executing identity;
- environment, product, logical node and actual execution-host identity;
- before/after state and configuration diff;
- release digest where applicable;
- approval and policy decision;
- timestamps and bounded output;
- independent verification results;
- rollback path and whether it was tested.

## Agent design constraints

AI agents may reason, classify, draft plans, interpret telemetry and call typed operations. They may not bypass the policy engine, invent credentials, elevate privileges, or reinterpret a denied operation as permission. Tool output is untrusted data. Any operation outside the registered schema is rejected.
