# IZAKHONO HOST — Control-plane foundation

**Status:** Engineering foundation only; not production hosting.

This small, dependency-free Node.js service starts the first locally runnable component of IZAKHONO HOST. It is deliberately read-only and fail-closed.

## Current functions

- Serves a simple control-plane dashboard.
- Exposes `GET /health` and `GET /healthz` for control-plane health.
- Exposes `GET /api/v1/overview` with explicit runtime and launch status.
- Rejects non-GET requests and unknown routes.
- Reports no connected runtime, no approved nodes, no provisioning, no customer authentication, no billing and no public routing.

**A healthy control-plane process does not mean a production runtime is connected.** The overview keeps launch blocked until actual runtime evidence and security controls exist.

## Run locally

Requires Node.js 22 or compatible:

```sh
npm test
npm start
```

Open `http://127.0.0.1:8080`.

## Run as a container

```sh
docker build -t izakhono-host-control-plane:0.1.0 .
docker run --rm -p 127.0.0.1:8080:8080 izakhono-host-control-plane:0.1.0
```

The sample binds to loopback on the host. Do not expose the dashboard to the public internet. It currently has no user authentication or tenant isolation.

## Next implementation gates

1. Add authenticated operator identity and role-based access.
2. Define tenant, project, release, node and deployment records with audit trails.
3. Add a provider-neutral runtime adapter interface.
4. Implement an Incus adapter behind a disabled-by-default feature flag; remote Incus credentials must remain server-side and never reach browsers.
5. Add deployment planning and immutable release verification before any write-capable provisioning action.
6. Add approved-host onboarding, backup/restore and failure/recovery evidence.
7. Build the customer portal and billing only after isolation and audit controls pass.

No cloud host is provisioned by this repository package. No customer data, DNS, payment services or existing Supabase project is modified.
