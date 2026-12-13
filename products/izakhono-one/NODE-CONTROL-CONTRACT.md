# IZAKHONO NODE Control Contract

## Authority

Production execution follows:

`IZAKHONO CONTROL -> IZAKHONO NODE -> IZAKHONO ONE`

A workstation, Docker Desktop installation, or Vercel project is not production authority.

## Node lifecycle

`DISCOVERED -> REGISTERED -> READY -> DRAINING -> OFFLINE`

A node can become `READY` only when it is registered, healthy, and reports a ready security posture.

## Deployment gate

A workload revision may be authorized only when:

- the node is registered;
- FORTRESS authorizes the owner/admin execution request;
- the node is healthy;
- the node security posture is ready; and
- the target revision is explicit.

Deployment is considered verified only after the node reports the same authorized revision while remaining healthy and secure.

## Fail-closed rules

- Unknown nodes cannot receive workloads.
- Unhealthy nodes cannot receive workloads.
- Draining/offline nodes cannot receive workloads.
- Unknown security posture cannot receive workloads.
- A revision different from the authorized revision cannot be marked deployed.
- Member access cannot authorize node execution.

## Canonical persistence contract

The existing `one` schema is the canonical database namespace; do not create a parallel registry or control-plane schema.

- `one.service_registry` — canonical service identities and catalogue.
- `one.service_runtime_state` — canonical service runtime state. IZAKHONO ONE reads it through `public.iz_one_service_runtime_read()`, a `SECURITY INVOKER`, `service_role`-only RPC. It returns only service slug, state, health, version and last-check timestamp; private metadata and event streams remain inaccessible. The `one` schema is not added to PostgREST's exposed-schema list.
- `one.service_events`, `one.runtime_events`, and `one.audit_events` — canonical service and audit event streams.
- `one.node_registry` and `one.node_events` — existing node-specific identity, health and event records. These extend the service registry; they do not replace it.
- `one.node_control_credentials` and `one.node_agent_credentials` — existing credential records. Credential-table verification is not yet wired into the ONE node-control API; current control and node tokens are injected through protected environment variables.

## Current implementation

`services/node-control.mjs` provides the deterministic control contract. `services/supabase-node-store.mjs` persists node identity and node events in the existing `one.node_registry` and `one.node_events` tables. `services/supabase-runtime-store.mjs` reads service state from `one.service_runtime_state` without writing or exposing private metadata.

Authenticated control endpoints are integrated into the ONE server entrypoint. Registry read failures and node-event persistence failures fail closed. The runtime API explicitly reports `foundation-fallback` when the canonical runtime state cannot be read. The Supabase API exposure gap is recorded as a blocker; no database or API configuration has been changed.

The remaining integration gate is to connect the authenticated node lifecycle to the authoritative owner CONTROL contract, wire credential verification to the approved credential source, and correlate service-level runtime transitions with the existing `one.service_events`, `one.runtime_events`, and `one.audit_events` contracts. No new tables are required for this work.

## Promotion evidence

`SOURCE VERIFIED -> CONTROL READY -> NODE READY -> DEPLOYMENT VERIFIED -> PUBLIC EDGE/TLS VERIFIED -> OWNED LIVE`

No production-live claim is made by this contract alone.
