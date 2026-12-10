# IZAKHONO FORTRESS Identity

Cloudflare Worker + D1 identity authority. Repository changes are not deployment or production approval.

## Existing session issuer

- D1-backed principals, password credentials, refresh sessions and security audit.
- PBKDF2-HMAC-SHA-256 password derivation with per-principal salts.
- Existing Creator service-binding session uses HS256 and live D1 session introspection.
- Secure, HttpOnly, SameSite=Strict cookies and origin/CSRF checks for session mutations.
- Existing Creator session audience remains `izakhono-creator`; do not reuse it for CONNECTA.

## OIDC protocol

- `GET /.well-known/openid-configuration` — discovery.
- `GET /.well-known/jwks.json` — public RS256 keys only.
- `GET /oauth/authorize` — authenticated Authorization Code flow with exact registered redirect URI, state, nonce and PKCE S256.
- `POST /oauth/token` — confidential-client Basic authentication, one-time 60-second authorization code, redirect equality and PKCE verifier validation.
- `GET|POST /oauth/userinfo` — signed access token and live D1 access-session/scope validation.
- `POST /oauth/revoke` — authenticated-client access-token revocation.
- ID/access token lifetime is five minutes. No implicit, hybrid, password, client-credentials or refresh-token grant is advertised.
- OIDC uses RS256 only. Private JWKs are read from `FORTRESS_OIDC_KEYSET_JSON`; only public `n` and `e` values are published.
- Keyset records support active, retiring and revoked states. Retiring keys are published/accepted only until their configured `publishUntil`.

## OIDC client and scope administration

All administrative endpoints require an active OWNER/SECURITY_ADMIN session with fresh TOTP authentication (within ten minutes), the configured Origin allowlist and CSRF header/cookie validation.

- `POST /api/fortress/admin/clients` — register a confidential client; only exact HTTPS redirect URIs are accepted. Client secret is returned once.
- `POST /api/fortress/admin/clients/rotate-secret` — rotate the client secret and revoke existing access sessions; new secret is returned once.
- `POST /api/fortress/admin/clients/disable` — disable a client and revoke its access sessions.
- `POST /api/fortress/admin/scopes/grant` — grant a registered protected scope to one active principal with a recorded reason.
- `POST /api/fortress/admin/scopes/revoke` — revoke a principal scope with a recorded reason.
- Every client and scope action is recorded in dedicated audit tables. Protected scopes are not inherited from client registration; each principal needs an active individual grant.
- Any principal with an active protected scope is required to complete MFA before receiving a full session. Live introspection/refresh enforce this, and OIDC authorization/token exchange/userinfo re-check scope grants.

## Privileged MFA

- Password login for OWNER, SECURITY_ADMIN, ANALYST and any principal granted protected OIDC scopes never issues a full session directly. It returns a short-lived, HttpOnly enrollment or challenge cookie.
- `POST /api/fortress/mfa/enroll` creates a 20-byte TOTP seed and returns a one-time enrollment secret/otpauth URI.
- `POST /api/fortress/mfa/verify` verifies the first TOTP code, activates the factor, creates ten single-use recovery codes and issues the authenticated session.
- `POST /api/fortress/mfa/challenge` verifies TOTP or consumes one recovery code.
- TOTP uses HMAC-SHA-1, six digits, 30-second steps, a one-step clock window and last-used-step replay protection.
- TOTP seeds are encrypted at rest with AES-256-GCM and authenticated additional data bound to the principal ID and key version. Recovery codes are stored as salted SHA-256 hashes and can be consumed only once.
- MFA method/time are stored on the session. Privileged session introspection and refresh reject legacy password-only sessions.
- Recovery-code authentication is marked as `recovery`, not `otp`; it does not satisfy CONNECTA's privileged OIDC OTP-assurance gate.

## Invitation and principal lifecycle

- `POST /api/fortress/admin/invitations` — issue a one-time invitation for SECURITY_ADMIN, ANALYST or VIEWER. A human identity-verification reference and reason are mandatory.
- `POST /api/fortress/invitations/accept` — accept a valid invitation once and set a password.
- `POST /api/fortress/admin/invitations/revoke` — revoke a pending invitation.
- `POST /api/fortress/admin/principals/role` — change an active principal role; active sessions and protected scope grants are revoked.
- `POST /api/fortress/admin/principals/disable` — disable a principal and revoke sessions/protected scopes.
- `POST /api/fortress/admin/principals/mfa-reset` — reset a non-owner principal's MFA after a recorded identity-verification reference; sessions are revoked and the user must re-enroll.
- The invitation token is shown once and must be delivered manually through an approved trusted channel. FORTRESS does not send invitation email in this milestone.
- The inviter records an external identity-verification reference; FORTRESS stores that reference but does not independently validate the underlying proofing record.
- The sole OWNER cannot be demoted, disabled or MFA-reset through ordinary lifecycle routes. Owner recovery requires a separate break-glass procedure.

## Mandatory release blockers — not complete

- Owner break-glass recovery and a reviewed MFA encryption-key rotation/re-encryption process.
- This service branch does not include a dedicated interactive login/consent UI. The OIDC authorization endpoint requires an existing authenticated FORTRESS session; verify the approved Creator/FORTRESS sign-in surface or implement a reviewed login UX before onboarding reviewers.
- Independent validation of the external human identity-proofing reference and secure invitation delivery.
- CONNECTA OIDC relying-party integration, dedicated client registration/configuration and immutable `iss` + `sub` audit attribution.
- Independent security review, operational monitoring/privacy acceptance and sanitized owned-runtime/D1/TLS evidence.
- No production issuer, OIDC keyset, MFA encryption key, client, D1 migration, route, DNS or secret has been provisioned by this source change.

## Required runtime configuration

- `FORTRESS_OIDC_ISSUER`: exact canonical HTTPS origin. It must be the verified public issuer origin; do not use an invented or placeholder hostname.
- `FORTRESS_OIDC_KEYSET_JSON`: managed secret containing an active RS256 private JWK and matching public JWK, plus any retiring public keys. Keep private key material out of source, chat, logs and D1.
- `FORTRESS_MFA_ENCRYPTION_KEY`: managed secret containing exactly 32 random bytes encoded as base64url. Do not reuse the OIDC signing key or session HMAC key.
- `FORTRESS_MFA_KEY_VERSION`: non-secret key-version label. Changing the encryption key without a reviewed re-encryption process makes existing TOTP seeds unreadable.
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
- `0005_principal_lifecycle.sql`

Do not apply remote migrations from this PR. Production D1 and runtime state must first be identified and independently verified.

## Release rule

This branch is source implementation and CI only. It is not production approval or an independent security certification. No deployment, remote migration, DNS/routing change, key provisioning, client activation or traffic cutover is authorized. CONNECTA appeal-review production access remains disabled until remaining recovery/proofing controls, CONNECTA relying-party integration, independent security review and real owned-runtime evidence all pass.
