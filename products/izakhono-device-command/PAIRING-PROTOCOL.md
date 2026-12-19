# Device pairing protocol

## Security model

- The owner first registers a pending device in the authenticated console.
- The server issues a cryptographically random 256-bit, one-time challenge with a short expiry.
- The Android companion creates an RSA-PSS key pair in Android Keystore. The private key is non-exportable.
- The companion signs the exact challenge bytes and sends the SPKI public key and signature over TLS.
- The server verifies proof of possession, checks organisation/device binding, then atomically consumes the challenge.
- The public key is bound to the device; the private key never leaves Android Keystore.
- Device activation remains a separate owner action after the device appears as paired-pending-activation.
- Credentials are revocable. Commands are short-lived, device-bound and signature-verified.

## Implemented source

`src/security/pairing.mjs` implements random challenge generation, SHA-256 challenge hashing, expiry checks and RSA-PSS proof verification.

## Still required before production

- Persistent challenge storage with atomic consume-once semantics.
- TLS-only API route wiring and strict request limits.
- Android Keystore key generation and signing implementation.
- Key rotation, device revocation and lost-device recovery.
- Server-issued signed command envelopes, expiry and replay protection.
- Pairing rate limits, abuse monitoring and owner notification.
- Independent security review and real Galaxy S24 Ultra acceptance tests.

The primitives do not themselves constitute an operational pairing service until wired to the authenticated API and durable storage adapter.
