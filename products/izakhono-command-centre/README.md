# IZAKHONO Universal Command Centre

First implementation slice for the shared construction-to-operations governance domain.

## Included

- Common project taxonomy for physical construction, digital products, hosting, business systems, AI systems and integrations.
- NODE01 software-identity validation that keeps the logical software identity separate from its runtime host.
- Incident lifecycle transitions with actor attribution, required human approval on approval-gated resolution, and evidence-backed closure.
- Universal project completion gate.
- A read-only command-centre snapshot aggregator.

## Run the domain tests

From the repository root:

```bash
npm run command-centre:test
```

## Boundaries

This package is domain logic, not a deployed service. It currently has no persistence, authentication adapter, dashboard, notification transport or live host collector. Those must be integrated with the repository's existing control-plane, FORTRESS and NODE01 components rather than implemented as competing identity or infrastructure systems.

No project, incident or host data is created by importing this module. A production adapter must provide authenticated identities, durable storage, authorization checks and append-only audit persistence before deployment.
