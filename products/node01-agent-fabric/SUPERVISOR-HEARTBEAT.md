# NODE01 → IZAKHONO Super Cloud heartbeat

This is the outbound software-node adapter for the report-only Supervisor bridge.

## Runtime configuration

Configure these values in the runtime's secret/configuration manager, not in source control:

- `NODE01_SUPER_CLOUD_URL`: private control-plane base URL; defaults to `http://super-cloud-control-plane:8180` for services on the same private Super Cloud network.
- `SUPER_CLOUD_SUPERVISOR_TOKEN`: the dedicated supervisor bearer token. It must match the token configured on the Super Cloud control-plane service.
- `NODE01_ID`: optional stable logical identity; defaults to `node01`.
- `NODE01_HEARTBEAT_INTERVAL_SECONDS`: optional interval; defaults to 30 seconds and is clamped to at least 15 seconds.

Use HTTPS whenever the connection crosses a private network boundary. Do not expose port 8180 publicly just to make this connection work.

## Start the heartbeat process

From the installed NODE01 Agent Fabric package:

```sh
node01-supervisor-heartbeat
```

One-shot connectivity check:

```sh
node01-supervisor-heartbeat --once
```

The process sends a heartbeat every 30 seconds and logs accepted/rejected outcomes without printing the token. It registers a logical software node only. It does not claim that physical infrastructure exists.

## Verification

The control-plane endpoint returns HTTP 202 for an accepted heartbeat. Read node status using:

```http
GET /v1/supervisor/status
Authorization: Bearer <SUPER_CLOUD_SUPERVISOR_TOKEN>
```

The node is reported as `stale` after 90 seconds without a successful heartbeat.

## Activation gate

The adapter is implemented and covered by unit tests. It is not active until the NODE01 runtime is configured with the URL and secret and the process is started. Keep the token in secure runtime secret storage; never commit it or paste it into chat.
