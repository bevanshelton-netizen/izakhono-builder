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

## Privileged MFA implementation in this branch

- Password login for `OWNER` and `SECURITY_ADMIN` never issues a full session directly. It returns a short-lived, HttpOnly enrollment or challenge cookie.
- `POST /api/fortress/mfa/enroll` creates a 20-byte TOTP seed and returns a one-time enrollment secret/otpauth URI.
- `POST /api/fortress/mfa/verify` verifies the first TOTP code, activates the factor, creates ten single-use recovery codes and issues the authenticated session.
- `POST /api/fortress/mfa/challenge` verifies TOTP or consumes one recovery code.
- TOTP uses HMAC-SHA-1, six digits, 30-second steps, a one-step clock window and last-used-step replay protection.
- TOTP seeds are encrypted at rest with AES-256-GCM. Recovery codes are stored as salted SHA-256 hashes and can be consumed only once.
- MFA authentication method/time are stored on the session. Privileged session introspection and refresh reject legacy password-only sessions.
- A recovery-code login is marked as `recovery`, not `otp`; it does not satisfy CONNECTA's privileged OIDC OTP-assurance gate.

## Mandatory release blockers — not complete

- Identity-proofed factor reset, recovery-code regeneration/replacement, MFA key rotation and a complete lost-device recovery procedure are not implemented.
- Audited invitation, reviewer provisioning, role lifecycle and client-registration workflows are not implemented.
- CONNECTA OIDC relying-party integration, dedicated client provisioning, independent security review and sanitized runtime acceptance are not complete.
- No production issuer, OIDC keyset, MFA encryption key, D1 client, route, DNS or secret has been provisioned by this source change.

## Required runtime configuration

- `FORTRESS_OIDC_ISSUER`: exact canonical HTTPS origin. It must be the verified public issuer origin; do not use an invented or placeholder hostname.
- `FORTRESS_OIDC_KEYSET_JSON`: managed secret containing an active RS256 private JWK and the matching public JWK, plus any retiring public keys. Keep private key material out of source, chat, logs and D1.
- `FORTRESS_MFA_ENCRYPTION_KEY`: managed secret containing exactly 32 random bytes encoded as base64url. Do not reuse the OIDC signing key or session HMAC key.
- `FORTRESS_MFA_KEY_VERSION`: non-secret key-version label. Changing the encryption key requires a reviewed re-encryption/rotation procedure; changing it without re-encrypting factors will make existing TOTP seeds unreadable.
- Existing `FORTRESS_SESSION_HMAC_SECRET` remains separate from OIDC and MFA keys.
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

Never commit a real keyset or MFA encryption key. Generate and store them only through the approved managed secret/key process, with independent verification that key pairs match.

## Database

Migrations are additive:
- `0001_identity.sql`
- `0002_access_session_jti.sql`
- `0003_oidc_authorization.sql`
- `0004_privileged_mfa.sql`

Do not apply remote migrations from this PR. Production D1 and runtime state must first be identified and independently verified.

## Release rule

This branch is source implementation and CI only. It is not production approval or an independent security certification. No deployment, remote migration, DNS/routing change, key provisioning, client activation or traffic cutover is authorized. CONNECTA appeal-review production access remains disabled until MFA recovery/lifecycle, audited provisioning, CONNECTA relying-party integration, independent security review and real owned-runtime evidence all pass.
