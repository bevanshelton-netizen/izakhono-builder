# IZAKHONO DEBT OS — authentication rate-limit contract

**Status: tested policy and adapter interface; no production rate-limit store or login endpoint is connected.**

## Policy

`src/auth-rate-limit.ts` defines a fail-closed policy for multiple independent fixed-window counters. It is intended to enforce both account and source limits (and may be extended to invitation/reset endpoints). All supplied buckets are consumed before a limit decision is returned, reducing leakage about which dimension triggered a denial. Store errors and malformed store responses deny the request.

The store interface requires an atomic increment operation shared by all NODE01 runtime instances. A per-process Map, in-memory counter, or instance-local cache is not an acceptable production implementation.

## Identifier privacy

The policy accepts only opaque 64-character SHA-256-shaped digests. The trusted caller must derive bucket keys with a server-held keyed hash (for example HMAC-SHA-256) over canonical account/source identifiers. Raw email addresses, usernames, phone numbers and IP addresses must never be passed to the store or written to application logs. A plain unkeyed hash of low-entropy identifiers is not sufficient protection against offline guessing.

## Fail-closed behavior

- Invalid bucket count, digest shape, limit, window or clock input is rejected.
- Every configured bucket is incremented, even if an earlier bucket has exceeded its limit.
- Any unavailable store or malformed response denies the request.
- The returned retry delay reflects the longest active denied window.
- Store implementation must atomically create/increment a fixed-window counter across all runtime instances, enforce expiry, and protect against unbounded key cardinality.

## Tests

`src/auth-rate-limit.test.ts` covers allowed requests, multiple simultaneous limits, consumption of every bucket, retry timing, store outage, malformed store output and rejection of raw identifiers. CI is defined in `.github/workflows/debt-auth-rate-limit.yml`.

## Production work still required

1. Select and verify the IZAKHONO-owned shared durable counter backend and its atomic increment/expiry semantics.
2. Implement HMAC key derivation with keys from the approved external secret facility and versioned rotation.
3. Add bounded cardinality, abuse telemetry without raw identifiers, cleanup/expiry and operational alerts.
4. Connect limits to login, password-reset, invitation and MFA challenge handlers; return generic account-safe responses.
5. Add concurrency tests against the actual shared backend and multi-instance runtime.
6. Complete independent security review before enabling authentication.

This change does not itself provide a durable backend, identify users, authenticate credentials, issue tokens, send messages or activate login. Production authentication remains disabled.
