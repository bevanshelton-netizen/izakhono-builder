# IZAKHONO HOST ↔ PROVISIONER — WebStart Integration Contract

**Status:** implementation-ready boundary; production activation remains gated.

## Verified current state

Read-only inspection of IZAKHONO WebStart project `yfawrenhudjomhnglfhq` on 22 December 2026 established:

- `webstart-site` is an active Edge Function (version 11). Its public renderer resolves a site by slug and returns `generated_html` only when `sites.status = 'published'`.
- `webstart-publish` is an active Edge Function (version 9), with JWT verification enabled. It requires a caller Bearer token, reads the target site using that caller's authorization, checks generated content, the `international-ready` quality gate (pass=true, score >=95), automated QA where applicable, and either an active subscription or a paid initial order.
- The publish function writes the published state, calls the public renderer to verify HTTP 200 + HTML + the expected site name, rolls the site back to `ready` if verification fails, and records a publish event after verification.
- `public.sites` currently contains **zero rows**. The functions being active does not mean a customer site has been published.
- The reference Provisioner adapter implementations in `infra/provisioner/provider_adapters.py` explicitly return `simulation: true`; they are not production operations and cannot satisfy acceptance.

## Required integration boundary

The WebStart publish function is the authoritative publication operation. The Provisioner must not duplicate its database writes, bypass its payment or quality gates, or mark a site LIVE based on a simulated adapter result.

Use a two-part workflow:

1. **Provisioner control plane:** create and persist a typed, idempotent publication job with tenant/site identity, desired action, correlation ID, current state, and audit events. Store no bearer token, password, API key, or other caller credential in job state, logs, evidence, or audit metadata.
2. **Authenticated customer publication hand-off:** while the customer is authenticated in IZAKHONO ONE/WebStart, invoke the existing `webstart-publish` function with that customer's current session Bearer token and `site_id`. The token is transport-only and must not be persisted or forwarded into a background queue.
3. **Evidence capture:** accept success only when the function returns `ok: true`, `verified: true`, the expected site ID and published URL, and a current verification timestamp. Persist the response's non-secret evidence and correlation IDs only.
4. **Independent reconciliation:** a separate verifier performs a no-cache GET/HEAD against the returned renderer URL, checks HTTP status, HTML content type, expected site identity, and the database publication state. A discrepancy moves the job to `BLOCKED` or `RECONCILIATION_REQUIRED`; it never guesses success.
5. **Customer handover:** the Provisioner can mark publication verified only after the above evidence is recorded. DNS ownership/resolution, custom-domain TLS, mail, backup/restore, and customer acceptance remain separate gates. A WebStart slug URL being reachable is not proof those other capabilities are live.

## Security and retry rules

- Keep `webstart-publish` JWT verification enabled.
- Enforce site ownership through the authenticated caller's existing RLS context; do not replace it with an unscoped service-role lookup.
- Do not put customer access tokens in PostgreSQL job rows, queue payloads, logs, error messages, or FORTRESS audit events.
- Use the existing publish function's idempotent state checks and add a Provisioner idempotency key/correlation ID at the orchestration layer. On timeout, reconcile the site state and publish event before retrying.
- A failed public verification must remain failed/rolled back; never override it from the orchestration worker.
- No arbitrary shell execution, remote host command, or production secret exposure is part of this adapter.

## Implementation sequence

1. Add a typed `webstart_publish` operation to the Provisioner contract with fields `site_id`, `correlation_id`, and an explicit `requires_customer_session: true` marker. The credential itself is never a contract field.
2. Add an authenticated client-side hand-off in the WebStart/IZAKHONO ONE application. It invokes the existing function using the live session; the Provisioner records only the operation request and resulting evidence.
3. Add a verifier/reconciler for the returned renderer URL and `sites`/ `publish_events` state.
4. Add tests for missing session, wrong owner, unpaid order, failed quality gate, renderer failure/rollback, duplicate request, timeout/reconciliation, and successful verified publish.
5. Only after a real authorized customer test site exists, run an end-to-end acceptance test. No synthetic site, fake payment, bypassed quality gate, or false production claim.

## Current decision

**Do not enable a background worker to publish on behalf of a customer until a secure delegated-authorization design exists.** The current publish API is intentionally caller-authenticated. This is a useful security boundary, not a reason to store customer tokens in the worker.

This contract is a source-controlled engineering specification. It does not deploy functions, change production data, register domains, modify DNS, or publish a site.
