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
- A manual pairing screen accepts the HTTPS control-plane URL and an owner/admin-issued challenge ID/value. `PairingClient` signs the proof, submits it over HTTPS and saves the one-time credential encrypted.
- `DeviceRequestSigner` prepares signed request headers with a timestamp, random nonce and SHA-256 body digest, matching the server canonical format.

It does not silently uninstall, disable, freeze or modify applications. The Android system confirmation remains authoritative.

## Important distribution constraint

The initial inventory implementation declares `QUERY_ALL_PACKAGES` so a privately distributed companion can enumerate installed applications on a personally owned device. Google Play restricts this permission to approved core use cases. A public Play Store release must undergo policy review; do not assume approval. For Play distribution, prefer the narrowest permitted package-visibility queries or an eligible enterprise-management distribution route.

## Not implemented yet

- Automated owner-console challenge handoff (QR/deep link) and complete end-to-end pairing verification. The manual challenge-entry client is implemented but has not been built or tested on an Android device.
- Hardware-backed key attestation and verification (not yet implemented; Android Keystore storage alone does not prove hardware-backed protection).
- Polling transport and action dispatcher integration (the envelope verifier and durable local replay ledger are now implemented as isolated components).
- Device heartbeat and revocation.
- Secure transport to the NODE01 control plane.
- Remote inventory upload.
- Remote action execution.
- Android Enterprise Device Owner provisioning.
- APK signing, CI build, device testing and release.

These are explicit release gates, not implied features. Android pairing UI and request-signing source is now connected to the API contract, but no APK build or on-device pairing has been verified.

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

## Signed command receipt foundation

`SignedCommandVerifier` verifies a FORTRESS RSA-PSS/SHA-256 envelope against a trusted public-key map, checks organisation/device binding, allow-listed action, issue/expiry window and payload digest, then delegates atomic command-ID/nonce replay rejection to `CommandReplayGuard`. The replay guard is an injected persistence interface; `SqliteCommandReplayGuard` now supplies a local SQLite implementation with unique command-ID/nonce constraints and expiry cleanup. The verifier is not yet connected to a polling transport or action dispatcher; it does not execute commands. Any app uninstall remains subject to Android's system confirmation, and APP_DISABLE remains unavailable unless a properly provisioned enterprise management capability authorises it.

Envelope payload JSON is canonicalized with recursively sorted object keys so server and Android verification use the same signed representation. The FORTRESS public key distribution, rotation and pinning ceremony must be completed before accepting production envelopes.

## Authenticated command transport

CommandPollingClient now uses DeviceRequestSigner for HTTPS polling and result acknowledgements. Pairing persists the server-issued device and organisation IDs alongside the encrypted credential. Polling verifies each FORTRESS envelope through SignedCommandVerifier and the SQLite replay ledger before returning it to a caller. The client deliberately does not execute the action: a separate policy/action adapter must apply Android permission boundaries and local confirmation requirements before any change.

## Android action policy boundary

`AndroidCommandActionAdapter` now classifies verified envelopes into read-only work, a user-confirmed uninstall intent, or a blocked action. It rejects protected packages, missing apps, system apps targeted by the user-app uninstall action, and all APP_DISABLE requests until Device Owner provisioning is implemented and verified. It only prepares an Intent; it never launches it. The Activity must explicitly present the confirmation flow and report the user's result.

## FORTRESS trust bootstrap

FortressTrustStore verifies an RSA SPKI public key against the SHA-256 fingerprint supplied by the authenticated owner console before pinning it. MainActivity now provides a manual pinning screen. DeviceCommandRuntime refuses to assemble the command client unless the device is paired and at least one FORTRESS key is pinned. Key rotation must pin the replacement key before the old key is unpinned.
