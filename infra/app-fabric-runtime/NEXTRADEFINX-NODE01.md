# NexTradeFinX — NODE01 release handoff

This application-specific cutover is invoked by `infra/app-fabric-runtime/izakhono-release` after the source revision has been retrieved. It does not make NODE01 a physical host: NODE01 is the IZAKHONO software runtime identity; `runtime_host` is the separate execution-environment locator.

## Required preconditions

The cutover fails closed unless all of the following are supplied by the approved IZAKHONO runtime control plane:

- `IZAKHONO_RELEASE_REVISION`: full 40-character source commit SHA.
- `IZAKHONO_PUBLIC_URL`: HTTPS origin for the already-authorized application route.
- `IZAKHONO_STATE_ROOT`: protected writable evidence/state directory.
- `IZAKHONO_RELEASE_CONTRACT`: contract asserting software-runtime identity, IZAKHONO ownership and `NOT_YET_PUBLIC`.
- `IZAKHONO_RUNTIME_BINDING_FILE`: approved `izakhono.runtime-binding/v1` JSON file.
- `IZAKHONO_OCI_REGISTRY`: IZAKHONO-controlled OCI registry/repository prefix.
- `IZAKHONO_RUNTIME_DEPLOY_ADAPTER`: executable, separately reviewed adapter installed by the runtime authority.

The binding file must include:

```json
{
  "schema": "izakhono.runtime-binding/v1",
  "logical_node_id": "NODE01",
  "identity_type": "software-runtime",
  "ownership": "izakhono-owned",
  "runtime_host": "<approved execution-environment locator>",
  "runtime_host_is_separate": true,
  "approved": true
}
```

The placeholder above is illustrative only. It is not an actual binding and cannot pass validation.

## Cutover sequence

1. Validate the release and approved runtime binding.
2. Build NexTradeFinX from the exact source revision and push it to the configured OCI registry.
3. Require the registry's immutable SHA-256 image digest.
4. Ask the separately installed IZAKHONO deploy adapter to deploy that digest to the bound execution environment under logical identity NODE01, on the private application network.
5. Check the configured HTTPS health endpoint.
6. Write a protected handoff record with acceptance and promotion still pending and `live:false`.

The deploy adapter is intentionally not fabricated or bundled in the source repository. It must be supplied by the owned runtime authority and must enforce the binding, private-network, non-root container, secret isolation and rollback policies. Registry authentication must already be configured in the approved runtime context; credentials must never be committed or passed as command-line values.

## Evidence boundary

A successful handoff and health response do not independently prove authentication, persistence, backup/restore, failover, payment dependencies, customer-data protection, or production acceptance. The release authority continues to record `live:false`. No public launch or live trading is authorized by this script.
