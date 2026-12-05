# IZAKHONO MAIL bridge

Internal application-to-SMTP adapter. It is not a public multi-tenant API and must remain behind IZAKHONO HOST EDGE until the production security review passes.

## Required environment

- `PORT` — listener port (default 8091).
- `SMTP_HOST`, `SMTP_PORT` — private Stalwart endpoint (defaults: stalwart:587).
- `SMTP_USER`, `SMTP_PASS` — dedicated least-privilege sender account. Never use the Stalwart recovery or System Administrator account.
- `SMTP_TLS_MODE` — `starttls` (default) or `tls`.
- `IZAKHONO_MAIL_TENANTS_JSON` — required tenant map, each with a unique token of at least 32 characters and an explicit `allowedFrom` list. The matching tenant token must equal the token configured in any calling internal service (such as HOST contact-gateway).
- `IZAKHONO_MAIL_IDEMPOTENCY_DIR` — persistent writable directory for idempotency records (default /var/lib/izakhono-mail-bridge/idempotency). Mount durable storage; ephemeral container storage is not acceptable.

Example shape (use generated secrets; never commit real values):

```json
{
  "izakhono": {
    "token": "REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS",
    "allowedFrom": ["info@example.org", "support@example.org"]
  }
}
```

## Security behaviour

- Each tenant has an independent bearer token and explicit sender allowlist.
- Token comparison uses constant-time comparison for equal-length values.
- Only one recipient per request is supported; sender, recipient and reply-to are validated.
- Header injection and invalid idempotency keys are rejected.
- Request bodies are capped at 128 KiB and oversized requests receive HTTP 413.
- Idempotency reservations are persisted per tenant using hashed identifiers; duplicate sends with the same key and payload are not submitted again. Reusing a key with a different payload returns HTTP 409. A pending/failed reservation fails closed and requires operator investigation before retry.
- Health output reveals no SMTP host, port, username or credential state.
- The bridge reports SMTP acceptance separately from final recipient delivery. A 202 response is not proof of inbox delivery.

## Operational limitations

- Rate limiting, durable multi-instance coordination, tenant-specific SMTP credentials, message queueing/retries, inbound mail processing and public API exposure are not implemented here.
- The idempotency directory must be on persistent storage and shared consistently if more than one bridge instance is ever deployed. Until distributed locking is independently implemented and tested, run one bridge instance only.
- Stalwart must independently enforce sender authorization for the dedicated SMTP account; the bridge allowlist is not a substitute for mail-server policy.
- Keep this service on the private mail network. Do not expose port 8091 directly to the public internet.

## Validation

Run `npm test` and `npm run check` in this directory. Live SMTP, TLS, DNS and external delivery acceptance are separate deployment gates.
