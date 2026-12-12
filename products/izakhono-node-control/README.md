# IZAKHONO NODE CONTROL

Independent, self-hostable node management software. This project is original IZAKHONO software and does not use SentinelX libraries, agents, APIs or control services.

## MVP scope

- Cross-platform Node.js agent (Node 20+) for Windows, Linux and macOS.
- Independent control-plane HTTP API.
- Bootstrap-token node enrollment; per-node bearer credentials are returned once.
- Outbound agent polling; no inbound ports required on managed Nodes.
- HMAC-signed job instructions and HMAC-verified results.
- Admin-protected node inventory and job queue.
- First safe capability: `health.snapshot` (hostname, OS, CPU count, uptime, memory and load).
- JSON persistence with restrictive file permissions.
- Arbitrary shell execution is deliberately not implemented.

## Run the control plane locally

```sh
cd products/izakhono-node-control
export NODE_CONTROL_ADMIN_TOKEN="$(openssl rand -hex 32)"
export NODE_CONTROL_BOOTSTRAP_TOKEN="$(openssl rand -hex 32)"
export HOST=127.0.0.1
export PORT=8790
npm start
```

The default is loopback-only HTTP for local development. For a production deployment, set `NODE_ENV=production`, `NODE_CONTROL_TLS_CERT` and `NODE_CONTROL_TLS_KEY`; startup refuses production without HTTPS. Keep both tokens out of source control and use a secret manager or protected service environment.

## Enrol a Node

Send `POST /api/v1/nodes/enroll` with the bootstrap token in `X-Bootstrap-Token` and JSON containing `name`, `platform` and `arch`. The response contains a one-time node token and signing secret. Store them in a protected agent config file; do not paste them into chat or commit them.

Example response credentials are intentionally not repeated or persisted by the control plane in plaintext: the server stores a hash of the bearer token and a signing secret used to authenticate queued work.

## Run the agent

Create a protected `node-agent.json` file:

```json
{
  "controlUrl": "https://node-control.example.invalid",
  "nodeId": "ENROLLED_NODE_ID",
  "token": "ONE_TIME_NODE_TOKEN",
  "signingSecret": "ONE_TIME_SIGNING_SECRET"
}
```

Then run `NODE_CONTROL_AGENT_CONFIG=/secure/path/node-agent.json node agent.mjs`. The agent makes outbound HTTPS requests, verifies signed jobs and returns signed results. HTTP is accepted only for loopback development.

## Admin API

- `GET /api/v1/admin/nodes` — inventory and latest health snapshot.
- `POST /api/v1/admin/jobs` — queue a job. Requires `Authorization: Bearer ADMIN_TOKEN`.
- `GET /health` — non-sensitive control-plane health.

Only `health.snapshot` is enabled in this MVP. Do not enable arbitrary remote shell execution. Future execution capabilities must be narrowly scoped, signed, audited, policy-gated and opt-in per Node.

## Verification

```sh
npm run check
npm test
```

## Production hardening before broad deployment

This MVP is a foundation, not a claim of production certification. Before enrolling business-critical systems, add mutual TLS/device certificates, token rotation and revocation, durable transactional storage, replay protection, job expiry/lease recovery, rate limiting, structured audit retention, signed agent releases, Windows service/Linux systemd installers, backup/restore, and independent security review.
