# IZA RIDE CONTROL STATION — Autonomous Operations v1

**Operating target:** automatic by default; humans handle exceptions and judgement calls.

This is the control-plane design and executable policy core for IZA RIDE. It is not a live dispatch service until connected to authenticated production APIs, event delivery, monitoring, and tested incident responders.

## What should run automatically
1. Driver/vehicle eligibility checks and shift readiness.
2. NAV provider status checks before any provider is used.
3. Trip request validation, matching, offer sequencing, expiry and reassignment.
4. Route calculation through IZAKHONO NAV; reroute on confirmed route changes.
5. Passenger trip-PIN challenge and server-side verification.
6. Fare calculation, driver earnings ledger, receipts and reconciliation.
7. Routine support classification, duplicate detection and status updates.
8. Vehicle/driver service reminders and provider SLA monitoring.
9. Health monitoring, retries, idempotency, dead-letter queues and audit events.
10. Operational dashboards, daily summaries and anomaly detection.

## Human-only / approval-gated decisions
- Emergency response where a trained responder must assess or coordinate intervention.
- Reports of assault, hijacking, injury, missing person, child safeguarding or immediate threat.
- Identity mismatch, suspected coercion, uncertain passenger identity or suspected account takeover.
- Driver suspension, permanent deactivation, serious complaints, refunds above policy thresholds, disputes and legal/regulatory exceptions.
- Any irreversible action with material financial, legal or safety impact.

Automation may freeze a risky transaction, preserve evidence, notify the correct response channel and request human review. It must not invent responder acknowledgement or claim that help is coming.

## Control Station operating modes
- **AUTONOMOUS:** normal operations; safe policy-approved work proceeds without operator clicks.
- **DEGRADED:** an integration is unavailable; pause only affected capabilities, apply safe fallbacks and notify the duty channel.
- **SAFE HOLD:** stop new trip assignment for affected driver, vehicle, provider, region or service when safety/eligibility cannot be established.
- **HUMAN REVIEW:** retain evidence and require an authorised person for a defined exception.
- **EMERGENCY:** initiate the configured emergency protocol and keep retrying/escalating until an accountable responder acknowledges or the approved contingency is activated.

## Non-negotiable gates
- No driver/vehicle dispatch unless eligibility is current.
- No service provider use unless NAV registration, approval, agreement and required credentials are current.
- No trip completion unless the trip state and passenger verification policy are satisfied.
- No financial posting without an idempotent transaction reference and reconciliation record.
- No sensitive identity documents/biometric templates in radio client, dispatch payloads or ordinary logs.
- No autonomous punitive decision based solely on an opaque risk score.
- No “SOS received”, “responder assigned” or “help is on the way” without corresponding verified backend state.

## Architecture
Event-driven control plane: authenticated APIs -> durable event queue -> policy/rules engine -> idempotent workflow workers -> NAV/identity/payment/dispatch adapters -> append-only audit log -> exception queue and operator console.

Every integration must be replaceable and every provider must be sourced from NAV's approved registry. Keep business entities, accounts, contracts and ledgers separate.

## Current implementation boundary
The accompanying `policy-engine.js` is a pure, testable decision core. It returns automatic actions, holds, and human escalation requirements. It does not connect to live systems, dispatch drivers, move money, or contact emergency services.
