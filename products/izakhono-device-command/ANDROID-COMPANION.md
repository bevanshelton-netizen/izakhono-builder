# Android companion — 0.1.0 prototype

## Current implementation

The Android module contains native Kotlin building blocks and an activity that:
- Displays Android manufacturer, model and OS version.
- Displays available storage on the app data volume and battery percentage.
- Lists packages visible to PackageManager.
- Labels system packages for review.
- Hides uninstall actions for a protected core package list.
- Opens Android's own package-delete confirmation for eligible user-installed apps.
- `DeviceKeyStore` creates a non-exportable RSA-3072 identity in Android Keystore and signs challenges using RSA-PSS/SHA-256.
- `DeviceCredentialStore` encrypts the one-time device credential with AES-256-GCM; its encryption key remains in Android Keystore.

It does not silently uninstall, disable, freeze or modify applications. The Android system confirmation remains authoritative.

## Important distribution constraint

The initial inventory implementation declares `QUERY_ALL_PACKAGES` so a privately distributed companion can enumerate installed applications on a personally owned device. Google Play restricts this permission to approved core use cases. A public Play Store release must undergo policy review; do not assume approval. For Play distribution, prefer the narrowest permitted package-visibility queries or an eligible enterprise-management distribution route.

## Not implemented yet

- Complete network pairing flow and credential persistence. A native `DeviceKeyStore` now creates a non-exportable RSA-3072 identity in Android Keystore, exports only the public SPKI key, and signs pairing challenges using RSA-PSS/SHA-256.
- Hardware-backed key attestation and verification (not yet implemented; Android Keystore storage alone does not prove hardware-backed protection).
- Signed command-envelope verification and replay protection.
- Device heartbeat and revocation.
- Secure transport to the NODE01 control plane.
- Remote inventory upload.
- Remote action execution.
- Android Enterprise Device Owner provisioning.
- APK signing, CI build, device testing and release.

These are explicit release gates, not implied features. The key and credential utilities are cryptographic building blocks only; neither is connected to a pairing screen or API request yet, and no APK build has been verified.

## Build prerequisites

- JDK 17
- Android SDK Platform 35
- Android Gradle Plugin 8.7.3
- Kotlin Android plugin 2.0.21

Build command from this directory:

```sh
gradle :app:assembleDebug
```

No APK is produced merely by committing this source. A successful build and Galaxy S24 Ultra installation test must be recorded before release claims.
