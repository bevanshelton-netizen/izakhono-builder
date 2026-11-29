# Control Centre API — Read-only MVP contract

**Version:** 1.0  
**Base path:** `/api/control-centre/v1`  
**Authentication:** owner session or short-lived scoped service identity; TLS required.  
**Current implementation status:** the protected read-only overview route is implemented in the existing IZAKHONO HOST Node runtime. The owner-facing browser route still requires an authenticated same-origin portal/backend-for-frontend (BFF); the runtime bearer token must never be sent to the browser.

## GET /overview

Returns a read-only, evidence-qualified snapshot. Responses must not include credentials, secret values, private keys, raw environment variables or unrestricted host logs.

### Required response

```json
{
  "schemaVersion": "1.0",
  "evidenceState": "PARTIAL",
  "generatedAt": "2026-11-29T17:00:00Z",
  "summary": {
    "applications": 0,
    "executionHosts": 0,
    "healthyNodes": 0,
    "openIncidents": 0
  },
  "inventory": [],
  "approvals": [],
  "recentOperations": [],
  "sources": {
    "applications": { "status": "VERIFIED", "observedAt": "2026-11-29T17:00:00Z" },
    "runtimeAgentInventory": { "status": "UNAVAILABLE" },
    "approvals": { "status": "UNAVAILABLE" },
    "operations": { "status": "UNAVAILABLE" }
  }
}
```

The example is a schema illustration, not a statement of current infrastructure counts. `PARTIAL` means at least one source is verified while other sources are unavailable or stale. Each summary field must be null unless its own source has fresh, attributable evidence. `VERIFIED` is permitted only when all required sources for the requested overview are verified. Never label stale, inferred, CI-only or repository-only evidence as VERIFIED. The dashboard must display partial status and preserve unknown values as unavailable.

### Inventory item

- `id`: stable opaque identifier
- `name`: human-readable host or node label
- `detail`: provider/region/OS summary, excluding secrets
- `status`: `HEALTHY | DEGRADED | OFFLINE | UNVERIFIED | PROVISIONABLE`
- `observedAt`: timestamp of actual host observation
- `evidenceId`: immutable evidence record identifier

### Approval item

- `id`: operation request ID
- `title`: concise action and target
- `detail`: scope and expected impact
- `status`: `AWAITING_OWNER | APPROVED | REJECTED | EXPIRED`
- `expiresAt`: approval deadline

### Recent operation item

- `id`: operation ID
- `title`: action summary
- `detail`: target and release identifier where applicable
- `status`: `SUCCEEDED | FAILED | ROLLED_BACK | RUNNING | VERIFYING`
- `completedAt`: timestamp where complete
- `evidenceId`: verification record identifier

## Error semantics

- `401`: unauthenticated
- `403`: authenticated but not authorised
- `503`: control-plane service unavailable
- `409`: conflicting or stale snapshot
- `429`: rate limit reached

Errors must not leak secret values, filesystem paths containing credentials or raw provider responses.

## Evidence freshness

The service must set a documented freshness window per evidence class. Expired evidence is reported as `UNVERIFIED`; it must not be silently promoted to healthy. Snapshot generation must identify partial data sources. A missing source must remain missing, not be replaced with zero unless zero is independently verified.

## Later write APIs

Write operations are intentionally excluded from this read-only MVP. Deployment, restart, provisioning, DNS, database, restore and credential workflows will be added only behind typed job schemas, idempotency, explicit policy checks, audit records and approvals.


## Source status

The `sources` object reports the independent status of each feed. Each source uses `VERIFIED | STALE | UNAVAILABLE | ERROR` and may include `observedAt` and a bounded `reasonCode`. Empty arrays mean "verified empty" only when the corresponding source status is VERIFIED. If a source is unavailable, the dashboard must say that the feed is unavailable rather than showing "none" or zero.


## Runtime implementation and browser boundary

The initial implementation is `GET /api/control-centre/v1/overview` in `products/izakhono-host/runtime/control-plane/server.mjs`. It reuses the existing `HOST_RUNTIME_TOKEN` authorization boundary and returns persisted site-registry and deployment-history information. Runtime-agent inventory, execution-host counts, health, approvals and incidents remain explicitly unavailable until their respective sources are connected.

The dashboard must call a same-origin owner-portal/BFF route. That server-side BFF authenticates the owner session, authorizes access, and injects the runtime bearer token when calling the HOST runtime over a trusted private connection. The bearer token must never be embedded in HTML, JavaScript, browser storage, query parameters or client-visible API responses. Do not expose the HOST runtime's administrative API directly to the public Internet.

The initial runtime endpoint is a snapshot of records held by IZAKHONO HOST. Its `applications` count means registered site records, not proof that those sites are publicly reachable or healthy. Deployment history is a record of operations, not a substitute for runtime acceptance evidence.
