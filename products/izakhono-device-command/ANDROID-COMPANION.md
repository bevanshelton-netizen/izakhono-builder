# Android companion — 0.1.0 prototype

## Current implementation

The Android module contains native Kotlin building blocks and an activity that:
- Displays Android manufacturer, model, OS version, app-visible storage and battery percentage.
- Lists packages visible to PackageManager and labels system packages for review.
- Hides uninstall actions for protected core packages.
- Opens Android's own package-delete confirmation for eligible user-installed apps.
- Creates a non-exportable RSA-3072 identity in Android Keystore and signs pairing challenges using RSA-PSS/SHA-256.
- Encrypts the one-time device credential with AES-256-GCM; its encryption key remains in Android Keystore.
- Pairs through an HTTPS control-plane endpoint using an owner/admin-issued one-time challenge.
- Prepares signed request headers with a timestamp, random nonce and SHA-256 body digest.

It does not silently uninstall, disable, freeze or modify applications. Android's system confirmation remains authoritative.

The owner console can issue and display the one-time challenge ID/value. Enter both values in the companion's pairing screen. The console challenge expires and is single-use; transfer it only through a trusted private channel. QR pairing is not yet implemented.\n\n## FORTRESS trust bootstrap

The authenticated IZAKHONO owner console exposes the public signing key through `GET /v1/security/fortress/public-key`. It displays key ID, RSA SPKI public key and SHA-256 fingerprint. Copy these values to the companion's trust section, compare the fingerprint through the trusted owner console, then pin. Never accept a key/fingerprint pair solely from the same untrusted message. The public key is not secret; the private signing key must remain inside the protected NODE01/FORTRESS runtime. Key rotation must pin the replacement key before removing the old one.

## Important distribution constraint

The initial inventory implementation declares `QUERY_ALL_PACKAGES` so a privately distributed companion can enumerate installed applications on a personally owned device. Google Play restricts this permission to approved core use cases. A public Play Store release must undergo policy review; do not assume approval. For Play distribution, prefer the narrowest permitted package-visibility queries or an eligible enterprise-management distribution route.

## Not implemented / release gates

- Hardware-backed key attestation and verification.
- Complete Activity wiring for polling, confirmation and acknowledgement/result recovery.
- Device heartbeat and revocation UI.
- Secure production transport to the NODE01 control plane.
- Remote inventory upload and Android Enterprise Device Owner provisioning.
- APK signing, successful CI build, installation and device testing.

The signed-command verifier, SQLite replay ledger, polling transport and action adapter are source components; they have not yet been verified together on a physical Android installation. Replay-safe crash recovery is still required before destructive command delivery is enabled.

## Build prerequisites

- JDK 17
- Android SDK Platform 35
- Android Gradle Plugin 8.7.3
- Kotlin Android plugin 2.0.21

Build command from this directory:

```sh
gradle :app:assembleDebug
```

No APK is produced merely by committing this source. A successful build and device installation test must be recorded before release claims.
