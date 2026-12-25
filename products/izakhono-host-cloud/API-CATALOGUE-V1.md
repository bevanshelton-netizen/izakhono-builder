# IZAKHONO HOST CLOUD — API Catalogue v1

Status: contract proposal; endpoints are not represented as deployed or publicly reachable.

## API principles

- Versioned REST/JSON API under /v1, with OpenAPI 3.1 as the machine-readable contract.
- Stable IZAKHONO resource IDs; provider IDs never appear in public responses.
- OIDC access tokens for users; scoped service/API credentials for automation.
- Tenant and project authorization on every request, including nested resource lookups.
- Idempotency-Key required for create, update, delete, payment and provisioning mutations.
- Cursor pagination, deterministic sorting, request IDs and typed error envelopes.
- Webhooks signed with rotating secrets, timestamp tolerance, replay protection and delivery retries.
- No secrets in query strings, logs, error messages or browser storage.
- Rate limits by tenant, identity, token and route class.

## API domains

### Identity and organisations
- /v1/identity/me
- /v1/organisations
- /v1/organisations/{organisationId}/members
- /v1/roles and /v1/invitations

### Projects and environments
- /v1/projects
- /v1/projects/{projectId}
- /v1/projects/{projectId}/environments

### Compute
- /v1/compute/regions
- /v1/compute/sizes
- /v1/compute/images
- /v1/instances
- /v1/instances/{instanceId}
- /v1/instances/{instanceId}/actions (power-on, power-off, reboot, rebuild)
- /v1/instances/{instanceId}/console (short-lived, scoped session only)

### Storage
- /v1/storage/volumes
- /v1/storage/volumes/{volumeId}
- /v1/storage/snapshots
- /v1/storage/buckets
- /v1/storage/buckets/{bucketId}/credentials (one-time secret delivery only)

### Network
- /v1/networks
- /v1/networks/{networkId}/subnets
- /v1/firewalls
- /v1/floating-ips
- /v1/load-balancers
- /v1/vpn/peers

### DNS and certificates
- /v1/dns/zones and /v1/dns/zones/{zoneId}/records
- /v1/certificates
- /v1/certificates/{certificateId}/renewals

### Kubernetes and application platform (later release)
- /v1/kubernetes/clusters
- /v1/kubernetes/clusters/{clusterId}/node-pools
- /v1/apps and /v1/apps/{appId}/deployments
These remain disabled until orchestration, isolation, support and cost controls are implemented.

### Operations
- /v1/jobs and /v1/jobs/{jobId}
- /v1/resources and /v1/resources/{resourceId}
- /v1/health (restricted detail)
- /v1/metrics (authorized tenant scope only)
- /v1/audit-events (read-only and role restricted)
- /v1/usage and /v1/usage/summary
- /v1/webhooks

### Commercial
- /v1/catalogue
- /v1/plans
- /v1/quotas
- /v1/usage-records
- /v1/invoices
- /v1/payment-methods (provider token references only)
- /v1/billing/preview

## Mutating request lifecycle

1. Authenticate principal and resolve tenant/project.
2. Validate scope, role, policy, quota and resource ownership.
3. Validate request schema and idempotency key.
4. Calculate complete upstream cost and IZAKHONO retail impact.
5. Require explicit cost approval where a billable action is involved.
6. Create durable job and return 202 with job ID.
7. Worker executes provider adapter call and stores scrubbed result.
8. Reconciler verifies observed provider state.
9. Emit signed webhook and audit event.
10. Update usage ledger only from reconciled provider evidence.

## Standard response envelope

Success returns the requested resource or:
{ "data": {}, "meta": { "request_id": "...", "next_cursor": null } }

Accepted asynchronous mutation:
{ "data": { "job_id": "...", "state": "queued" }, "meta": { "request_id": "..." } }

Error:
{ "error": { "code": "quota_exceeded", "message": "Request cannot be completed.", "request_id": "..." } }

Internal provider exception text, credentials and infrastructure topology must never be returned to customers.

## Standard error codes

- authentication_required
- permission_denied
- tenant_scope_mismatch
- validation_error
- resource_not_found
- resource_conflict
- idempotency_conflict
- quota_exceeded
- cost_approval_required
- provider_unavailable
- provider_capacity_unavailable
- rate_limited
- operation_not_supported
- internal_error

## Operational API requirements

OpenAPI contract tests, generated SDKs, API changelog, deprecation policy, per-tenant quotas, webhook replay protection, audit export and status reporting are release requirements. API health endpoints must not disclose secrets, private addresses or tenant data.
