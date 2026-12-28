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

- One-shot HTTPS pairing client and owner-initiated pairing screen. The companion accepts the owner-console device/challenge details, signs the challenge using the non-exportable RSA-3072 Android Keystore identity, posts the proof to `/v1/pairing/complete`, and encrypts the returned one-time credential with AES-256-GCM in Android Keystore-backed storage. The device remains `paired_pending_activation` until the owner activates it.
- Hardware-backed key attestation and verification (not yet implemented; Android Keystore storage alone does not prove hardware-backed protection).
- Signed command-envelope verification and replay protection.
- Device heartbeat and revocation.
- Device credential authentication, signed heartbeat and signed command-envelope verification.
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


Pairing client implementation is source-level only until an authenticated API URL and durable PostgreSQL store are deployed. The app deliberately requires an HTTPS endpoint and owner-generated one-time pairing challenge; it does not silently discover or trust a server. No pairing has been performed against a live service.


## Optional Shizuku/Sui adapter

The Android companion includes the Shizuku API/provider, explicit permission request and typed UserService. The owner must start Shizuku/Sui, grant DEVICE COMMAND permission and tap the connect control. The service reports whether it runs as ADB, root/Sui or another UID. Standard Android mode does not depend on Shizuku.


## Canta-style app controls — current draft increment

The current Shizuku adapter adds a typed AIDL operation for disabling or re-enabling one selected user-installed application. The service revalidates the package identifier, rejects the protected Android/Google/Samsung set, confirms the app is not a system app, protects all packages currently resolving the HOME/launcher role, and applies the PackageManager enabled-state change. The Android companion displays a per-app confirmation dialog before invoking it and offers re-enable as a recovery path. No system-app disable, bulk action, silent operation or remote dispatch is included. This increment remains subject to CI and on-device testing; Shizuku ADB/root permission differences may cause a fail-closed result.


## Owner-approved package state and local audit

The current source adds per-application Disable and Re-enable actions for eligible user-installed packages. Each action requires a local confirmation dialog. The privileged service revalidates package syntax, rejects its own companion package, blocks the protected Android/Google/Samsung list, rejects system apps, and dynamically protects every package resolving the HOME role. Package state changes use Android PackageManager enabled-state APIs; errors are returned as failures rather than silently retried.

Each attempted package-state action is recorded in the app-private audit file. Event contents are encrypted with AES-GCM using a non-exportable Android Keystore key and include timestamp, action, package, Shizuku runtime identity, package state before/after, and result. The owner can inspect the most recent entries in the companion. This is a local encrypted audit trail only: it is not remote, tamper-proof, or a substitute for the production FORTRESS/NODE01 audit service. If local audit writing fails after an operation, the UI reports that separately; the already-attempted operation is not automatically repeated.

No system-app disable, bulk execution, silent action, remote dispatch, or production device control is included. CI success does not replace a real-device test on the target Android/Samsung build.
