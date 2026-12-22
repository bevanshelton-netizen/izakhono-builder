# APP FABRIC — NODE01 Software Runtime Activation

## Purpose

This document defines the software-native activation path for IZAKHONO APP FABRIC. NODE01 is the stable IZAKHONO software/runtime identity. Its execution environment is separate, replaceable infrastructure. No owner workstation or one-click desktop launcher is a production prerequisite.

This document does not declare APP FABRIC deployed or live. It separates the already-verified NODE01 control/runtime capability from the additional APP FABRIC deployment and acceptance work still required.

## Verified platform baseline — 22 December 2026

The connected IZAKHONO WebStart Supabase project (`yfawrenhudjomhnglfhq`) reports `ACTIVE_HEALTHY`. The production NODE01 heartbeat is integrated into the existing `social-command-worker` Edge Function, invoked by the active `izakhono-social-command-worker` cron job every minute. A separate `node01-control-plane-heartbeat` cron job also runs every minute. The standalone `runtime/node01-worker/index.ts` package is not the production worker; `runtime/node01-worker/README.md` identifies it as a future independently deployable package.

Read-only runtime records show:

- `one.node_registry`: NODE01 is registered in `production`, state `ready`, health `healthy`, security posture `ready`.
- Runtime version: `1.0.0`; revision: `node01-runtime-v1`.
- Runtime provider: `IZAKHONO WebStart Edge Runtime`.
- The recorded runtime binding preserves `logical_node_id: NODE01`, `identity_type: software-runtime`, and `runtime_host_is_separate: true`.
- The production `social-command-worker` emitted a healthy NODE01 software-runtime heartbeat at 19:41 UTC on 22 December 2026. The separate managed control tick emitted a healthy heartbeat at 19:41 UTC. Both cron jobs were observed active with the `* * * * *` schedule.
- The managed control tick reported its scheduler and business-engine cron jobs active, with their latest runs succeeded.
- The current runtime capability allowlist includes `node.inspect`, `heartbeat`, and `runtime.health`. The production worker processes only `node.inspect` from the NODE01 queue; its metrics explicitly report `arbitrary_shell_execution: false`. It explicitly does not provide arbitrary shell execution.
- The control record reports `public_status: not-live`.

This is evidence that the NODE01 software runtime and its managed control plane are operating through the existing scheduled Edge Function. It is not evidence that a separately deployable worker package is running, nor that the APP FABRIC Docker workload, public EDGE route, TLS, or customer acceptance has passed.

## Software-native architecture

```text
IZAKHONO CODE
     |
     v
IZAKHONO BUILDER / release contracts
     |
     v
IZAKHONO PROVISIONER
  plan -> validate -> register -> provision
     |
     v
NODE01 software control plane
     |
     v
approved runtime deployment adapter
     |
     +--> APP FABRIC Gateway
     +--> CRM / REVENUE / TASKS / FLOW
     |
     v
independent health + persistence + integration evidence
     |
     v
IZAKHONO EDGE / TLS verification
     |
     v
acceptance -> explicit promotion -> LIVE (only if every gate passes)
```

NODE01 remains the logical software identity throughout. The execution environment is selected and bound separately by the managed runtime/deployment adapter. Runtime migration or replacement must not change the NODE01 identity.

## APP FABRIC workload

The existing container package defines the internal topology:

- APP FABRIC Gateway as the authenticated integration boundary.
- CRM, REVENUE, TASKS and FLOW as private services.
- Private service-to-service networking; no direct public service ports.
- Secrets supplied through the approved secret/configuration contract, never committed into source or release artifacts.
- Durable persistence with backup and isolated-restore evidence.
- Payment-confirmed state remains owned by the verified payment/reconciliation path and is not accepted from browser-facing intake.

The repository's `activate-node01.sh` is a runtime deployment adapter for an already approved execution environment with the required container/network capabilities. It is not a desktop activation procedure and is not proof of a running production workload. Its prerequisites must be met by an approved managed execution environment. The current production NODE01 worker is an Edge Function and does not itself demonstrate that this container deployment adapter has executed.

The historical `START-APP-FABRIC-NODE01.cmd` launcher is a legacy convenience wrapper. It must not be treated as the canonical production control plane, a required operational step, or evidence of NODE01 identity.

## Required activation sequence

1. **SOURCE** — select the canonical APP FABRIC source revision.
2. **PLAN** — validate application manifests, dependency contracts, runtime port, health paths and rollback artifact identity.
3. **BUILD** — produce immutable Gateway and service artifacts.
4. **VALIDATE** — run manifest, security, non-root, secret and integration contract tests.
5. **PACKAGE** — record immutable artifact digests and provenance.
6. **REGISTER** — register the release and its target in the IZAKHONO control plane.
7. **PROVISION** — create/update only the typed resources required by the approved manifest.
8. **DEPLOY** — dispatch the artifact through the approved managed runtime adapter to the separately bound execution environment.
9. **HEALTH** — collect fresh service-level health and release-identity evidence from the running workload.
10. **PERSISTENCE** — prove durable write/read, backup integrity and isolated restore.
11. **INTEGRATION** — run the authenticated, non-writing Gateway-to-CRM proof and scoped FLOW adapter checks.
12. **EDGE/TLS** — independently verify approved DNS, public route and HTTPS behaviour.
13. **ACCEPTANCE** — run product-specific end-to-end acceptance tests and verify payment boundaries.
14. **PROMOTE** — promote only the exact immutable release with all required evidence.
15. **MONITOR/ROLLBACK** — retain monitoring, prior verified release and a tested rollback path.

Every stage must produce an addressable receipt. A later stage cannot manufacture evidence for an earlier stage.

## Current APP FABRIC status

| Area | Status |
|---|---|
| NODE01 software identity standard | Established |
| NODE01 managed software runtime | Healthy heartbeat observed via scheduled `social-command-worker` Edge Function |
| NODE01 managed control tick | Healthy heartbeat observed via separate one-minute cron job |
| NODE01 runtime capabilities | Restricted allowlist; no arbitrary shell |
| APP FABRIC source and container package | Present in repository |
| APP FABRIC deployment to managed runtime | Not yet independently verified |
| APP FABRIC service health | Not yet independently verified |
| APP FABRIC backup/restore on production runtime | Not yet independently verified |
| Public EDGE/TLS for APP FABRIC | Not yet independently verified |
| APP FABRIC customer acceptance | Not yet independently verified |
| APP FABRIC LIVE promotion | Blocked pending evidence |

## Safety and ownership rules

- NODE01 is software; never identify it with an execution host, hostname, VM, container host or physical asset.
- Do not require a personal workstation or desktop launcher to activate, operate, monitor or recover the production platform.
- Do not invent or reuse an execution-environment locator. The runtime binding must come from the authoritative managed runtime.
- Do not expand the runtime's task allowlist or grant arbitrary command execution merely to make deployment convenient.
- Keep secrets out of Git and out of build artifacts.
- Keep public intake default-deny and origin-scoped.
- Do not accept payment confirmation from browser-originated APP FABRIC events.
- Do not mark APP FABRIC connected or live from source presence, CI success, a healthy control-plane heartbeat, or container build success alone.
- External services remain bounded, replaceable resilience adapters; they do not become the authority for NODE01 identity or the owned release record.

## Next implementation gate

The next engineering gate is to connect the existing APP FABRIC manifest/build/provisioning pipeline to an authenticated, narrowly scoped managed deployment adapter for the registered NODE01 software runtime. That adapter must accept only approved immutable artifacts, use typed deployment actions, emit runtime evidence, and preserve the current restricted task allowlist. After that, APP FABRIC can proceed through workload health, persistence, integration, EDGE/TLS and acceptance gates.

Until those gates produce fresh evidence, NODE01's managed runtime may be reported healthy while APP FABRIC remains not-live.
