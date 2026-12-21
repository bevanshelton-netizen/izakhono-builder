# IZA RIDE Control Station — Owned Integration Plan

## Reuse existing IZAKHONO services

| Concern | Canonical service | Control Station responsibility |
|---|---|---|
| Identity | IZAKHONO ID / approved identity adapters | Consume verified, minimal eligibility results |
| Navigation | IZAKHONO NAV | Request routes; never invent route endpoints |
| Scheduled jobs | IZAKHONO TASKS | Delayed follow-ups, reminders, recovery windows |
| Workflow lifecycle | IZAKHONO EXECUTION OS | Track run state, blockers, evidence and completion |
| Application data | IZAKHONO Core / approved owner data adapter | Use only after runtime, isolation, backups and restore are verified |
| Security | FORTRESS | Authorize provider calls and record security decisions |
| Voice | IZAKHONO VOICE / approved telephony adapter | Spoken prompts and exceptional-case escalation |
| Payments | iKhokha only | Consume signed payment outcomes; redirects are not payment proof |

## Event processing contract
1. Authenticated ingress with service identity, signed request, freshness, replay protection and payload limits.
2. Durable inbox; persist before acknowledging; unique key is entity_id plus event_id.
3. Deterministic policy evaluation first. AI may classify or recommend but cannot override safety, eligibility, payment or legal policy.
4. Durable work queue with leases, bounded exponential retry and dead-letter handling.
5. Idempotent adapters using stable keys and recorded provider references.
6. Durable outbox for outbound commands; retry until acknowledged or routed to human review.
7. Append-only audit with policy version, actor, timestamps, correlation ID and outcome.
8. Monitoring for queue age, dispatch latency, retries, dead letters, NAV availability, SOS acknowledgement and ledger mismatches.

## Safety routing
- Normal operations run automatically only when every required gate passes.
- If a required dependency is unavailable, hold only the affected workflow and retry safely.
- If eligibility is uncertain, do not dispatch.
- Emergency incidents are created and escalated automatically; trained responders remain accountable for intervention.
- Never claim emergency acceptance or dispatch without authenticated acknowledgement.
- Human overrides are authenticated, reason-coded, scoped, time-limited and audited.

## NAV and TASKS boundaries
The NAV source documents health, runtime, search and route APIs, but NAV's own completion gates still require owned-runtime, imports, DNS/TLS, endpoint and device verification. Discover the configured NAV base URL from protected runtime configuration; do not hardcode an unverified public URL.

IZAKHONO TASKS already provides persistent scheduled tasks, run history, entity scoping, an optional signed runner and idempotent FLOW receipts. Use it for delayed follow-ups, reminders, service checks and recovery windows. It is not a high-throughput real-time ride-dispatch event bus. Dispatch requires a dedicated durable inbox/queue in the Control Station runtime.

## Release sequence
1. Review this source foundation and pass product-specific tests.
2. Implement the private runtime and durable inbox/outbox.
3. Connect verified owned identity, NAV and TASKS adapters.
4. Connect payment outcomes to iKhokha only.
5. Add responder-backed emergency escalation and prove acknowledgement/retry behavior.
6. Deploy to an approved IZAKHONO-owned runtime; test backup/restore and staged simulations.
7. Enable a controlled pilot only after legal, safety, security and operational acceptance.

No production release is implied by this document or by CI passing.