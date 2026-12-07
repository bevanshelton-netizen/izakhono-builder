# IZAKHONO Trusted Administrator Device & Passkey Security Standard

**Status:** Mandatory security architecture standard (implementation must be separately evidenced)
**Owner:** IZAKHONO AFRICA (PTY) LTD.
**Scope:** IZAKHONO AI, Execution OS, owner/admin consoles, and every privileged IZAKHONO interface
**Security authority:** IZAKHONO identity authority and FORTRESS policy enforcement

## 1. Security decision

IZAKHONO administrator access must support a trusted-device experience using platform passkeys (WebAuthn/FIDO2). On Android, the device may ask the administrator to verify using the phone's configured biometric or device screen-lock credential. IZAKHONO must never receive, store, or process the fingerprint, face template, PIN, or Android unlock secret.

This is a cryptographic authentication flow—not a browser check that assumes a phone is unlocked, not a shared password, and not an authentication bypass.

## 2. Authority and trust boundaries

- IZAKHONO's identity authority remains the source of truth for administrator identity, roles, passkey credentials, sessions, device trust, revocation, and audit.
- FORTRESS enforces policy, risk controls, step-up requirements, secret boundaries, and security event recording.
- The application UI, PWA, service worker, device label, IP address, browser fingerprint, and local storage are never identity authorities.
- A passkey proves control of a registered credential for the configured relying-party ID. It does not by itself grant administrator privileges; the identity authority must resolve the credential to an active account and current role.
- No external hosting or identity provider may silently become the authoritative owner of IZAKHONO administrator identity. Any approved adapter remains replaceable and subordinate to IZAKHONO policy.

## 3. Enrollment requirements

1. Enrollment is available only after a strong, already-authenticated administrator identity has been verified.
2. Require a fresh authentication challenge before adding or replacing an administrator passkey.
3. Use WebAuthn registration with a cryptographically random, single-use challenge, exact approved HTTPS origin and relying-party ID, server-side challenge storage, and strict origin/RP-ID validation.
4. Require user presence and user verification (userVerification: required).
5. Prefer a platform authenticator for Android device convenience. Permit a separately enrolled hardware security key or approved recovery method so loss of one phone does not lock out the owner.
6. Store only the public credential material and necessary credential metadata on the server. Private keys and biometric material remain protected by the authenticator.
7. Bind enrollment to an explicit owner-approved device record; device names are labels only and are not proof of trust.
8. Notify the account owner of enrollment, replacement, and revocation events.

## 4. Authentication and session requirements

- Authenticate with WebAuthn assertion challenges generated and verified server-side.
- Validate challenge, origin, RP ID hash, signature, credential status, user-verification flag, sign counter where supported, account status, and current authorization policy.
- Challenges are short-lived, single-use, and protected against replay.
- After successful authentication, issue a server-managed session using a Secure, HttpOnly, appropriately SameSite cookie over HTTPS. Rotate the session identifier after authentication and privilege changes.
- Do not put session tokens, refresh tokens, passkey private material, or administrator secrets in localStorage, sessionStorage, URLs, analytics, logs, or service-worker caches.
- Keep an already authenticated owner session available within its configured lifetime and risk policy; do not repeatedly prompt for username/password during ordinary navigation on the enrolled device.
- Define absolute and idle session expiry, renewal, logout, server-side revocation, and concurrent-session policy. Device trust must never mean an unlimited session.
- The PWA service worker must not cache authenticated API responses, privileged HTML, credentials, or private account data. Logout and revocation must invalidate server sessions even if the app remains installed or offline.
- Offline mode must never grant privileged operations.

## 5. Step-up authentication

Require fresh WebAuthn user verification (or an explicitly approved equivalent) for high-impact actions, including:
- adding/removing administrators or changing roles;
- enrolling, replacing, or revoking passkeys and recovery methods;
- changing identity, security, FORTRESS, EDGE, DNS, secrets, or runtime policy;
- authorising production releases, deployment promotion, rollback, or infrastructure mutations;
- exporting sensitive records, changing payment authority, or disabling security controls.

Step-up authorization must be action-bound, short-lived, single-use, and audited. Ordinary browsing and low-risk navigation should not trigger repeated prompts.

## 6. Device loss, recovery, and revocation

- Provide a server-side owner-controlled device/credential inventory with last-used time, enrollment time, status, and revocation action.
- A lost, stolen, replaced, or suspected-compromised device must be revocable centrally. Revocation invalidates its credentials and all associated sessions promptly.
- Recovery must use a separately secured recovery credential or owner-controlled recovery process with strong identity verification, notifications, audit, and a cooling-off or review policy for high-risk changes.
- Never make an emailed link or knowledge-only security question the sole recovery factor for privileged access.
- Provide emergency break-glass access only as a separately governed, time-limited, audited process with alerting and post-event review.

## 7. Audit, monitoring, and response

Record security-relevant events: enrollment, authentication success/failure, challenge rejection, step-up, session creation/rotation/expiry, logout, revocation, recovery, role change, and privileged action. Logs must identify the account, credential/device record, event, timestamp, outcome, and correlation ID without recording secrets or biometric data.

Apply rate limits, anomaly detection, alerting for new-device enrollment and suspicious access, and FORTRESS policy checks. Protect audit records from ordinary administrator alteration.

## 8. Android and browser behavior

- Use standards-based WebAuthn/passkeys supported by the Android browser and credential manager. The Android system UI performs the biometric or screen-lock verification.
- Do not claim that every browser, device, or configuration supports identical passkey behavior. Detect support and offer an approved fallback.
- Require HTTPS and a stable, exact IZAKHONO relying-party domain. Do not enroll production credentials on preview domains.
- Installing the PWA is not enrollment and does not authenticate a user. Reinstalling the app must not bypass server authentication or revocation.

## 9. Implementation and release gates

This document is a binding design and security requirement, not evidence that the feature is already implemented or live. Before production acceptance, deliver:
- identity-authority WebAuthn registration and assertion verification;
- persistent credential, device, session, and revocation records with access controls;
- FORTRESS policy integration and privileged-action step-up;
- CSRF protection for cookie-authenticated state-changing requests;
- tests for invalid origin/RP ID, expired/replayed challenge, invalid signature, revoked credential, missing user verification, session fixation, CSRF, logout/revocation, role changes, recovery, and service-worker cache isolation;
- dependency/security review, independent code review, and CI evidence;
- verified end-to-end tests on supported Android devices and browsers;
- operational recovery, incident response, and audit procedures.

Status must be reported honestly as designed, implemented, CI-verified, environment-verified, or production-accepted. No team may label this feature production-ready or claim it is protecting a live administrator interface until all applicable gates pass.

## 10. Prohibited shortcuts

Never disable authentication for an owner, trust a device solely by IP/browser fingerprint, store reusable bearer tokens in browser storage, accept unsigned client claims, reuse challenges, accept arbitrary origins, expose privileged APIs through a static PWA, or treat a successful frontend animation as authentication.

**Required outcome:** The owner can access IZAKHONO from an enrolled Android phone using the phone's secure passkey verification, remain signed in for ordinary use within a controlled session, and receive fresh verification only for sensitive actions—while IZAKHONO retains authoritative identity, policy, audit, and revocation control.
