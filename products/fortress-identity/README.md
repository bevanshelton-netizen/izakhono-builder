# IZAKHONO FORTRESS Identity

Cloudflare Worker + D1 identity authority. Repository changes are not deployment or production approval.

## Existing session issuer

- D1-backed principals, password credentials, refresh sessions and security audit.
- PBKDF2-HMAC-SHA-256 password derivation with per-principal salts.
- Existing Creator service-binding session uses HS256 and live D1 session introspection.
- Secure, HttpOnly, SameSite=Strict cookies and origin/CSRF checks for session mutations.
- Existing Creator session audience remains `izakhono-creator`; do not reuse it for CONNECTA.

## OIDC implementation in this branch

- `GET /.well-known/openid-configuration` — discovery.
- `GET /.well-known/jwks.json` — public RS256 keys only.
- `GET /oauth/authorize` — authenticated Authorization Code flow with exact registered redirect URI, state, nonce and PKCE S256.
- `POST /oauth/token` — confidential-client Basic authentication, one-time 60-second authorization code, redirect equality and PKCE verifier validation.
- `GET|POST /oauth/userinfo` — signed access token and live D1 session validation.
- `POST /oauth/revoke` — authenticated-client access-token revocation.
- ID/access token lifetime is five minutes. No implicit, hybrid, password, client-credentials or refresh-token grant is advertised.
- OIDC uses RS256 only. Private JWKs are read from `FORTRESS_OIDC_KEYSET_JSON`; only public `n` and `e` values are published.
- Keyset records support active, retiring and revoked states. Retiring keys are published/accepted only until their configured `publishUntil`.
- Client registrations are fixed D1 records; dynamic client registration is not supported.

## Mandatory release blockers — not complete

- Privileged MFA enrollment, challenge, recovery and step-up are not implemented in this milestone. OIDC checks the session MFA timestamp and `otp` method. A client with `require_mfa=1` fails closed unless the authenticated session contains fresh verified MFA context. Existing password-only sessions do not satisfy this condition.
- Audited invitation, reviewer provisioning, role lifecycle and client-registration workflows are not implemented.
- CONNECTA OIDC relying-party integration, dedicated client provisioning, independent security review and sanitized runtime acceptance are not complete.
- No production issuer, signing key, D1 client, route, DNS or secret has been provisioned by this source change.

## Required runtime configuration

- `FORTRESS_OIDC_ISSUER`: exact canonical HTTPS origin. It must be the verified public issuer origin; do not use an invented or placeholder hostname.
- `FORTRESS_OIDC_KEYSET_JSON`: managed secret containing an active RS256 private JWK and the matching public JWK, plus any retiring public keys. Keep private key material out of source, chat, logs and D1.
- Existing `FORTRESS_SESSION_HMAC_SECRET` remains separate from OIDC signing keys.
- Continue to keep `FORTRESS_BOOTSTRAP_SECRET` out-of-band and remove/rotate it after one-time owner bootstrap.

A keyset must have this shape (all values below are placeholders, not keys):

```json
{
  "activeKid": "fortress-rs256-2026-01",
  "keys": [
    {
      "kid": "fortress-rs256-2026-01",
      "status": "active",
      "privateJwk": { "kty": "RSA", "n": "<private-key-material>", "e": "AQAB", "d": "<managed-secret-only>" },
      "publicJwk": { "kty": "RSA", "n": "<matching-public-modulus>", "e": "AQAB" }
    }
  ]
}
```

Never commit a real keyset. A production key must be generated and stored through the approved managed secret/key process, with independent verification that the private and public components match.

## Database

Migrations are additive:
- `0001_identity.sql`
- `0002_access_session_jti.sql`
- `0003_oidc_authorization.sql`

Do not apply remote migrations from this PR. Production D1 and runtime state must first be identified and independently verified.

## Release rule

This branch is source implementation and CI only. No deployment, remote migration, DNS/routing change, key provisioning, client activation or traffic cutover is authorized. CONNECTA appeal-review production access remains disabled until MFA, audited provisioning, relying-party integration, independent security review and real owned-runtime evidence all pass.
