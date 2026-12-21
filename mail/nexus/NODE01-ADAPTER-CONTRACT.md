# NODE01 ↔ NEXUS MAIL adapter contract

Status: CONTRACT ONLY — no live NODE01 API is currently exposed by the inspected repository components.

## Boundary

NODE01 is the stable IZAKHONO software identity. The adapter connects NEXUS MAIL to a future authenticated NODE01 control-plane client. It does not bind NODE01 to a host, hostname, VM, container, IP address or provider.

The currently inspected `autonomy/software-node.mjs` is a local CLI backed by JSON files. `autonomy/node-registry.mjs` is a local file-backed registry. Neither is a network API or an authentication authority. NEXUS MUST NOT call either as if it were a remote control plane.

## Required injected client

The control-plane owner must supply an authenticated client implementing:

- `identity()` → `{ logicalNodeId: "NODE01", identityType: "software-runtime", authenticated: true, principal: string }`
- `publishInternalMail({ envelope, idempotencyKey, audience })` → an acknowledgement with `accepted: true` and a stable `receiptId`
- `appendMailAudit(event)` → an acknowledgement with `recorded: true`

The client is injected by trusted runtime composition. It must not be constructed from untrusted request data. Authentication, authorisation, transport security, replay protection and secret custody belong to the real NODE01 control-plane client and FORTRESS boundary.

## Dispatch rules

1. Verify the client identity before any operation.
2. Require exact NODE01 logical identity and software-runtime type.
3. Require an authenticated non-empty principal.
4. Accept only internal NEXUS routes; external SMTP is a separate adapter.
5. Publish only opaque ciphertext envelopes.
6. Use deterministic idempotency keys.
7. Record an audit event for accepted or rejected dispatch attempts.
8. Fail closed on missing methods, failed identity, rejected acknowledgement or audit failure.
9. Never log message plaintext, ciphertext, credentials or key material.
10. A successful adapter acknowledgement is not proof of recipient delivery; delivery receipts and mailbox acceptance remain separate states.

## Not implemented here

No production API URL, token format, workload credential, endpoint path, queue technology, key service or network topology is assumed. Do not create placeholders that look like real endpoints. Implement the concrete client only after the actual NODE01 control-plane contract and FORTRESS-issued workload identity are verified.
