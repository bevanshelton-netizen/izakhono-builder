# IZAKHONO CONTINUOUS EXECUTION ENGINE

## Purpose

Provide the layer between an approved IZAKHONO objective and a verified result: select the next safe task, execute it through an owned adapter, verify evidence, repair recoverable failures, and stop only at a genuine external gate.

## Operating contract

`OBJECTIVE → PLAN → QUEUE → EXECUTE → VERIFY → REPAIR → RETRY → PROMOTE → HANDOVER`

A completed task automatically unlocks the next dependency. There is no NEXT button in the workflow.

## Stop conditions

Pause only when:
1. owner credentials or approval are required;
2. a financial transaction needs explicit authorization;
3. domain/DNS delegation, an external account or a real execution substrate is required;
4. a safety/security policy blocks execution;
5. the evidence gate fails after the configured retry budget.

A normal build error is not a stop condition. It enters repair/retry.

## Evidence rule

Never mark live, deployed, mail-ready, payment-ready or customer-ready from source code alone. Promotion requires the evidence declared by the task manifest.

## Adapter model

- `builder` — IZAKHONO-native Builder;
- `code` — IZAKHONO CODE with Git mirrors as optional export;
- `deploy` — IZAKHONO NODE, with reversible external fallback only where authorised;
- `data` — IZAKHONO DATA and approved database adapters;
- `dns` — IZAKHONO EDGE and approved registrar/DNS bridges;
- `mail` — IZAKHONO MAIL;
- `payments` — IZAKHONO PAY, with iKhokha preferred for South African checkout;
- `security` — FORTRESS;
- `observe` — IZAKHONO OBSERVE.

Adapters are replaceable capabilities, not foundations. The Builder and control plane remain IZAKHONO-owned.

## Native Builder execution

`autonomy/runner.mjs` is deterministic. It reads `engine-manifest.json`, selects dependency-ready tasks, records transitions and invokes the native Builder adapter. `autonomy/ai-agent.mjs` and `autonomy/ai-agent-worker.mjs` support explicit and goal-decomposed plans.

The current native website generator can create portable website artifacts using the local model adapter or deterministic fallback. Arbitrary application/code generation, isolated full-stack project editing and deployment are separate capabilities and must not be claimed complete until their own tests and acceptance evidence pass.

## Long-running execution

The scheduled GitHub worker is a heartbeat and a reversible mirror, not the source of truth. The long-term target is the same runner and queue on IZAKHONO NODE. NODE01 is a logical software identity, not a physical machine. External execution platforms remain optional, reversible capacity.
