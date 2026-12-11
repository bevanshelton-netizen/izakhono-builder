# Control Station automation matrix

| Workflow | Default handling | Human involvement |
|---|---|---|
| Driver/vehicle eligibility | Automatic checks before dispatch | Review exceptions and appeals |
| NAV provider approval | Automatic fail-closed registry check | Provider onboarding and disputes |
| Driver matching | Automatic policy-based matching | Only unresolved exceptions |
| Trip offer/expiry/reassignment | Automatic with deadlines and idempotency | None in routine flow |
| Navigation/rerouting | NAV engine and voice prompts | Safety-critical route exception |
| Passenger PIN | Automatic server verification | Identity mismatch / suspected coercion |
| Fare and earnings | Automatic calculation and ledger posting | Disputes, reversals, high-value exceptions |
| Routine support | Automated triage and approved responses | Unresolved or sensitive cases |
| Emergency/SOS | Automatic incident creation and escalation attempts | Trained responder owns response |
| Fraud/risk signals | Automatic containment and evidence preservation | Human review before punitive action |
| Provider SLA | Automatic monitoring, alerts and safe reassignment | Contractual remedies and termination |
| System outage | Automatic retries, degraded mode and safe holds | Duty operator for prolonged outage |
| Daily reporting | Automatic reconciled reports | Management review |

## Required controls
- Durable queue, dead-letter handling, retries with exponential backoff and idempotency keys.
- Signed service-to-service identity and least-privilege access.
- Append-only audit events with timestamp, actor, policy version and correlation ID.
- Metrics and alerts for queue lag, failed jobs, dispatch latency, SOS acknowledgement latency, NAV availability and ledger mismatches.
- A kill switch by capability, region, provider and vehicle class.
- Human override is authenticated, reason-coded, time-limited and audited.
- No model-generated action may bypass deterministic safety/eligibility rules.
