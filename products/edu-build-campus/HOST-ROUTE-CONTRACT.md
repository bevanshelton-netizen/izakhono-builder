# EDU-BUILD HOST and EDGE route contract

This is the release contract for the IZAKHONO-owned HOST/EDGE/FORTRESS integration. It does not claim that any route is deployed.

## Route ownership

| Route | Handler | Access |
|---|---|---|
| `/`, `/index.html`, `/privacy.html` | EDU-BUILD public static site | Public |
| `/student.html`, `/student-course.html`, `/staff.html` | EDU-BUILD student and staff static clients | Page assets may be served, but all personal data and learning content require an authenticated API session and role/assignment checks |
| `/api/edu-build/v1/*` | `src/http.mjs` API adapter | Registry/FORTRESS session required except public health and approved public catalogue |
| `/auth/*` | IZAKHONO Registry/FORTRESS | Not implemented in this product; use the existing owned identity service |

HOST serves only an explicit static-file allowlist. It must not expose repository files, migrations, tests, configuration, environment values, source maps or directory listings. Unknown paths return a safe 404. EDGE routes the API prefix to the EDU-BUILD service adapter and does not proxy it to an external platform.

## Required response headers

Apply these at HOST/EDGE, not only in HTML metadata:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains` after HTTPS is verified across the institutional domain.
- `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: no-referrer`.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()` unless a separately approved learning feature requires one.
- `X-Frame-Options: DENY` as a compatibility fallback.
- Student API responses: `Cache-Control: no-store, private`.
- Static hashed assets may be cached only when the release process gives them immutable versioned filenames.

The CSP must be expanded deliberately if an approved video/media domain or internal object-store origin is introduced. Do not add wildcard sources.

## Session and browser security

- Registry/FORTRESS is the session authority. EDU-BUILD never creates a parallel password store.
- Session cookies must be `Secure`, `HttpOnly`, and `SameSite=Lax` or stricter, scoped to the smallest appropriate path/domain.
- Never put access or refresh tokens in localStorage, sessionStorage, query strings or DOM attributes.
- The student client uses same-origin requests with `credentials: 'same-origin'`; the API does not enable permissive CORS.
- Mutating routes validate the request Origin and require JSON or the explicitly documented binary content type.
- Private document and lesson-resource links are short-lived, never stored as public URLs, and must be served from private object storage.
- Student pages declare `noindex,nofollow,noarchive` and `no-referrer`; these are not substitutes for server-side authorization.
- Do not log request bodies, identity documents, student work, access tokens, signed URLs or full personal records.

## Operational gates

Before routing real traffic:
1. Verify the owned HOST runtime and EDGE route configuration.
2. Connect Registry session verification, trusted JWKS retrieval and FORTRESS revocation checks.
3. Verify the private PostgreSQL application role, tenant RLS and migration order.
4. Provision the EDU-BUILD private MinIO bucket and confirm its private bucket policy and encryption.
5. Connect the mandatory malware scanner and storage orphan reconciliation.
6. Apply approved privacy notice, consent, retention and incident-response procedures.
7. Run authenticated smoke tests for student ownership, staff assignment, CSRF/origin policy, private document access, signed-resource expiry and cache headers.
8. Verify backup/restore and disaster recovery.

No public admissions or student record access is enabled merely because the static files or API source exists.
