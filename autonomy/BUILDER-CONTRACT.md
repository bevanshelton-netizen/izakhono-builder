# IZAKHONO Builder Contract v2

## Objective

Make an authorized IZAKHONO project behave like a continuous build-to-completion workstream rather than a sequence of manual NEXT prompts.

## Execution loop

`OBJECTIVE → PLAN → BUILD → TEST → REPAIR → VERIFY → PROMOTE → NEXT TASK`

The control plane advances automatically whenever dependencies and evidence are satisfied.

## Builder provider

**IZAKHONO-native Builder is the sole built-in Builder execution provider.** The native adapter is implemented in `autonomy/native-builder.mjs` and routed through `autonomy/builder-adapter.mjs`.

- No external Hercules account, credits, proprietary workflow API or hosted builder runtime is required.
- Legacy Hercules adapter references are retired and must not be selected by the execution manifest.
- External AI models may be optional content-generation adapters; they are not the Builder control plane or source of truth.
- The native Builder must return evidence for every completed stage and must report unsupported capabilities as waiting or failed, never as successful.

## Adapter contract

A builder adapter receives:
- task id and title;
- lifecycle stage and action;
- approved project goal;
- required evidence.

It returns:
- `completed` — the stage ran and evidence is available;
- `waiting` — a genuine capability, credential, approval or infrastructure dependency remains;
- `failed` — execution was attempted and did not pass.

## Retry policy

Recoverable build and test failures enter repair/retry within the manifest budget. External waiting states do not consume retry budget; the heartbeat wakes them again when a dependency may have changed.

## Production evidence

No task may be marked live, launched or production-ready solely because code was generated. Promotion requires current public HTTPS, owned-runtime, security, data, backup/restore, rollback and end-to-end acceptance evidence appropriate to the product.

## Owner gates

Pause only for genuine external dependencies:
- owner credential or approval;
- financial authorization;
- domain/DNS delegation or third-party account;
- security exception;
- actual execution capacity or infrastructure.

An owner gate is a dependency, not a manual NEXT prompt.

## Continuous heartbeat

`.github/workflows/izakhono-continuous-execution.yml` runs the native engine on push and on a five-minute schedule. The persisted state is a workflow artifact in the source repository; it is not proof of an owned NODE runtime.
