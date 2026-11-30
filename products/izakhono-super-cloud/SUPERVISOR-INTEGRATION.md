# IZAKHONO Supervisor ↔ Super Cloud endpoint

## Routes

- `POST /v1/supervisor/heartbeat` — report the state of one logical software node.
- `GET /v1/supervisor/status` — inspect registered nodes and heartbeat freshness.
- `GET /health` — unauthenticated process health only; it does not prove node capacity or production readiness.

## Authentication

Set `SUPER_CLOUD_SUPERVISOR_TOKEN` in the runtime's secret manager. Generate a unique high-entropy token (at least 32 random bytes). Do not reuse `SUPER_CLOUD_ADMIN_TOKEN`, commit the token, or send it in chat. If the supervisor token is unset, both supervisor routes return HTTP 503. Invalid credentials return HTTP 401.

## Heartbeat example

```http
POST /v1/supervisor/heartbeat
Authorization: Bearer <secret-from-runtime-secret-store>
Content-Type: application/json

{
  "node_id": "node01",
  "node_type": "software",
  "status": "healthy",
  "version": "1.0.0",
  "roles": ["chief-supervisor", "portfolio-orchestrator"],
  "capabilities": { "heartbeat": true, "read_only_reporting": true }
}
```

A successful heartbeat returns HTTP 202. Nodes are logical software identities; no physical machine is implied. A node becomes `stale` in the status response when its last heartbeat is more than 90 seconds old.

## Safety boundary

This bridge is report-only. It does not expose workload creation, shell execution, arbitrary job dispatch, deployment, production promotion, secret retrieval, or infrastructure mutation. Existing administrator routes remain separately protected by `SUPER_CLOUD_ADMIN_TOKEN`. The endpoint is not considered live until the service is deployed, its private URL is configured, the supervisor secret is installed in secure secret storage, and authenticated health/heartbeat tests pass.

## Deployment variables

- `PORT` (default 8180)
- `DATA_DIR` (default `/data`; must be on persistent storage)
- `SUPER_CLOUD_ADMIN_TOKEN` (required by the existing compose deployment)
- `SUPER_CLOUD_SUPERVISOR_TOKEN` (required to activate supervisor routes)
