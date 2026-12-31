# Business Engine internal worker security

The following endpoints perform privileged server-side work and must never be exposed as unauthenticated public triggers:

- `POST /api/worker` — claims and executes queued business workflow jobs.
- `POST /api/worker/status` — synchronises provisioner status.
- `POST /api/hosting/release-dispatch` — claims and dispatches an application release to an owned runtime target.

## Required secret

Configure `IZAKHONO_INTERNAL_WORKER_TOKEN` in the Business Engine's server-side runtime secret store.

- Generate at least 32 cryptographically random bytes.
- Send it only as `Authorization: Bearer <token>` from a trusted scheduler or internal caller.
- Never place it in browser code, query parameters, logs, source control, or a customer-visible response.
- Keep it separate from `IZAKHONO_NODE_DISPATCH_KEY`, `IZAKHONO_NODE_KEY`, merchant keys and owner login credentials.
- Rotate it by updating the runtime secret and all trusted callers together.

If the secret is missing or shorter than 32 bytes, the endpoints return HTTP 503 and do not execute. A missing or incorrect bearer token returns HTTP 401. Comparison uses a constant-time byte comparison after checking equal lengths.

## Caller contract

Example internal request:

```http
POST /api/worker
Authorization: Bearer <IZAKHONO_INTERNAL_WORKER_TOKEN>
Content-Type: application/json
```

The same header is required for the status and release-dispatch endpoints. A scheduler must use a protected server-side secret; do not configure a public browser or unauthenticated cron URL.

## Operational gate

After configuring the secret, test each endpoint from the trusted scheduler path:
1. No authorization header returns 401 (or 503 if the secret is not configured).
2. An incorrect token returns 401.
3. A correct token reaches the handler.
4. Release dispatch remains independently gated by a registered, healthy owned runtime target and an immutable verified artifact.

This endpoint authentication is an additional control. It does not replace owner authentication, node registration, artifact integrity checks, deployment acceptance, rollback evidence, or payment/regulatory release gates.
