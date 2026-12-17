# IZA RIDE Control Station — Private Runtime v0.1

A private, standard-library Python service backed by SQLite WAL. This is not a live dispatch system.

## Implemented
- HMAC-authenticated requests, timestamp freshness and one-time nonce replay protection.
- Durable event inbox with entity/event idempotency.
- Policy decision receipt with policy version and idempotent decision retries.
- Fail-closed human/emergency holds; held modes create no executable jobs, and held actions are recorded in audit.
- Narrow allowlist for low-risk automatic actions.
- Durable queue with worker leases, lease expiry recovery, bounded exponential retry and dead-letter state.
- Append-only runtime audit protected by SQLite triggers.
- Entity-scoped records, request body limit, 15-second socket inactivity timeout for slow/incomplete clients, a 64-request concurrency ceiling with HTTP 503 back-pressure, and no body logging.
- Provider-registry persistence/domain layer: entity-scoped provider submissions, separate provider/driver/vehicle review records, expiring verification outcomes, fail-closed eligibility and append-only provider audit.
- Encrypted evidence-vault adapter intended for a future IZAKHONO Core private object-storage integration; the actual Core API, authentication and storage contract remain unverified, so no production connection is permitted. AES-256-GCM encryption happens before upload; authenticated data binds each object to entity, provider, subject, evidence type and media type. Only PDF/JPEG/PNG signatures are accepted, with an 8 MiB limit. Reads require a valid short-lived malware-scanner HMAC attestation; the adapter fails closed while no scanner is configured.
- Provider registry stores evidence references and reviewer outcomes only; it does not store raw identity documents, bank details or uploaded file content.

## API
GET /healthz is liveness only. Authenticated POST routes:
- /v1/events
- /v1/events/{event_id}/decision
- /v1/jobs/claim
- /v1/jobs/{job_id}/complete
- /v1/jobs/{job_id}/retry
- /v1/providers/registration (registry role)
- /v1/providers/{provider_id}/reviews/{subject_type}/{subject_ref} (reviewer role)
- /v1/providers/{provider_id}/activate (reviewer role)
- /v1/providers/{provider_id}/eligibility (dispatch role; fresh, entity-scoped check)
- /v1/providers/{provider_id}/evidence/{evidence_ref}/scan-result (scanner role; records CLEAN, INFECTED or ERROR with subject/provider binding)
- /v1/assignments (registry role; creates PENDING_REVIEW driver/vehicle/category assignments)
- /v1/assignments/{assignment_id}/review (reviewer role; APPROVE or REJECT)
- /v1/assignments/{assignment_id}/suspend (reviewer role; suspend an active assignment)
- /v1/assignments/verify (dispatch role; exact-scope, fresh assignment verification)

Provider registration, reviewer decisions, activation, dispatch eligibility, scanner-result recording and driver/vehicle assignment lifecycle are exposed as authenticated HTTP routes. The encrypted Core evidence-vault adapter, evidence-upload orchestrator and NAV dispatch gate are separate server-side libraries. The upload orchestrator now enforces encrypted upload before authenticated private registry scan-result posting and leaves stored evidence pending when scanning or registry reconciliation is incomplete; it is not yet wired into a live provider upload HTTP service. Expiry monitoring and production scanner provisioning remain open gates.

Required runtime headers: X-IZAKHONO-Client (ingress, policy, worker, registry, reviewer, scanner or dispatch according to route), X-IZAKHONO-Timestamp (Unix seconds), X-IZAKHONO-Nonce (unique), X-IZAKHONO-Signature (hex HMAC-SHA256). Each role has a separate HMAC secret and route authorization.
Signature input: timestamp.nonce.HTTP_METHOD.path.sha256(raw_body)

## Run tests
python3 -m unittest discover -v

## Start locally
Set seven separate, unique random secrets (all different from one another), each at least 32 characters: IZA_RIDE_INGRESS_HMAC_SECRET, IZA_RIDE_POLICY_HMAC_SECRET, IZA_RIDE_WORKER_HMAC_SECRET, IZA_RIDE_REGISTRY_HMAC_SECRET, IZA_RIDE_REVIEWER_HMAC_SECRET, IZA_RIDE_DISPATCH_HMAC_SECRET and IZA_RIDE_SCANNER_HMAC_SECRET. Also set IZA_RIDE_WORKER_ID, IZA_RIDE_REGISTRY_ID, IZA_RIDE_REVIEWER_ID and IZA_RIDE_SCANNER_ID to the single configured principal for each role on this runtime. The runtime rejects claim/complete/retry requests that present any other worker_id. Then run python3 server.py. The client-role header is fixed by route: ingress may submit events; policy may record decisions; worker may claim/complete/retry jobs; registry may submit providers; reviewer may record subject reviews and activate only fully eligible providers; scanner may record document scan results; dispatch may read the current provider eligibility decision. Registry and reviewer request identities are bound to configured runtime principals, not trusted from caller-supplied labels. This v0.1 deployment model supports one registry and one reviewer principal per runtime; multi-user reviewer credentials require a separately audited principal-to-key map. Defaults bind to 127.0.0.1:9987; database defaults to ./iza-ride-control.db.

## Safety boundaries
- The NAV dispatch-gate library is implemented but not connected to a live dispatch engine. No iKhokha, identity, VOICE or emergency provider adapter is connected.
- A separately authenticated policy-engine service must submit decisions. Production must use distinct keys for ingress, policy and workers.
- The allowlist excludes money movement, driver assignment, identity decisions and emergency contact actions.
- HUMAN_REVIEW and EMERGENCY are stored as HELD. No responder acknowledgement is implied.
- No internet-facing deployment, TLS, secrets vault, backups, monitoring or NODE01 registration is included.
- SQLite is a single-node initial queue; validate throughput, durability and restore before any pilot.

Evidence-vault design and rollout gates: [EVIDENCE-VAULT.md](./EVIDENCE-VAULT.md). Scanner contract and NAV evidence gate: [SCANNER-INTEGRATION.md](./SCANNER-INTEGRATION.md). Fresh dispatch authorization: [DISPATCH-GATE.md](./DISPATCH-GATE.md). Driver-offer orchestration boundary: [DISPATCH-ORCHESTRATION.md](./DISPATCH-ORCHESTRATION.md). The encrypted Core adapter, evidence-upload orchestrator and NAV dispatch gate are libraries only; no Core project, service account, production scanner, secrets or storage resource has been provisioned. The private runtime records per-document scanner outcomes and blocks provider eligibility until all evidence references are CLEAN. Driver/vehicle assignments are separately submitted, reviewer-approved, category-scoped, suspendable and expiry-checked; only ACTIVE exact-scope assignments pass dispatch verification. The dispatch orchestrator checks provider eligibility against the configured NAV eligibility service and checks driver/vehicle assignment against a separate configured private Control Station registry URL. The private registry route is not a NAV map-engine endpoint; both URLs must be independently configured. The durable offer adapter is still injected and not connected to a live dispatch service.

Source and tests only. Not live or deployed.

## Policy adapter
`../policy-adapter.js` connects the existing deterministic JavaScript policy engine to the private runtime. It submits events through the ingress role and decisions through the separate policy role. Only the runtime's narrow allowlist is queued; unsupported actions are recorded as withheld in the append-only policy audit. Emergency and human-review decisions remain held. The adapter does not execute NAV, dispatch, payment, identity or emergency actions.
