# Private Runtime — Deployment Gates

Do not deploy or expose publicly until all gates are evidenced.

1. Inspect actual NODE01 owner runtime, service conventions, resources and private network.
2. Separate HMAC keys for ingress, policy and workers; rotate them; store in IZAKHONO owner secret store. Configure an explicit `IZA_RIDE_WORKER_ID`; the runtime accepts only that worker principal for claim/complete/retry. Deploy one worker identity per isolated runtime until per-worker credential mapping is implemented.
3. Bind privately behind approved IZAKHONO edge/TLS; default-deny public ingress.
4. Prove persistent volume, WAL checkpoint, restart recovery, disk-full behavior and backup/restore.
5. Test lease expiry, worker crash, retry backoff, dead-letter and idempotent replay.
6. Connect existing deterministic policy-engine.js through authenticated adapter; reject decisions from other identities.
7. Monitor queue depth/age, ingress errors, replay attempts, retries, dead letters, DB health and audit integrity.
8. Validate schemas, rate limits, secret rotation, penetration review and entity isolation.
9. No dispatch, settlement, identity decision or SOS until dedicated adapters and responder/provider acknowledgement are proven.
10. Run simulations, staff-only pilot, incident drill, rollback and owner sign-off.

Passing CI does not satisfy host, security, operational or regulatory gates.
