# IZA RIDE CONTROL STATION — Autonomous Operations v1

**Operating target:** automatic by default; humans handle exceptions and judgement calls.

This is the control-plane design and executable policy core for IZA RIDE. It is not a live dispatch service until connected to authenticated production APIs, durable event delivery, monitoring, and tested incident responders.

## Automatic workflows
Driver/vehicle eligibility; NAV provider checks; trip validation, matching, offers and reassignment; NAV routing; passenger PIN verification; fares and driver earnings; receipts and reconciliation; routine support; service reminders; provider SLA monitoring; retries, audit and reporting.

## Human-only / approval-gated decisions
Emergency intervention; assault, hijacking, injury, missing-person or child-safeguarding cases; identity mismatch or suspected coercion; permanent driver deactivation; serious disputes; high-value refunds; legal exceptions; irreversible actions with material financial, legal or safety impact.

Automation can freeze a risky transaction, preserve evidence and request review. It must not invent responder acknowledgement or claim help is coming.

## Operating modes
- AUTONOMOUS: normal policy-approved work proceeds without operator clicks.
- DEGRADED: affected capability is paused or safely limited while recovery runs.
- SAFE HOLD: unsafe or unverified activity is stopped.
- HUMAN REVIEW: authorised judgement is required.
- EMERGENCY: incident escalation continues until an accountable responder acknowledges or approved contingency activates.

## Non-negotiable gates
- No dispatch unless driver and vehicle eligibility are current.
- No provider use unless NAV registration, approval, agreement and credentials are current.
- No financial posting without verified trip state, idempotent transaction reference and reconciliation.
- No sensitive identity documents or biometric templates in the radio client or ordinary logs.
- No autonomous punitive decision based solely on an opaque risk score.
- No SOS success claim without verified backend acknowledgement.

## Existing IZAKHONO services
Reuse NAV for routing, TASKS for scheduled work, EXECUTION OS for workflow evidence, Core for data only after production gates pass, FORTRESS for security policy, VOICE for communications, and iKhokha as the sole payment gateway. See SYSTEM-INTEGRATION.md.

## Architecture
Authenticated APIs -> durable event inbox -> deterministic policy engine -> durable work queue -> idempotent adapters -> append-only audit log -> exception queue and operator console. Use event-envelope.schema.json.

## Current implementation boundary
The policy-engine.js module is a pure decision core. It returns automatic actions, holds and human escalation requirements. It does not connect to live systems, dispatch drivers, move money or contact emergency services. The durable event runtime and production adapters remain the next implementation phase.