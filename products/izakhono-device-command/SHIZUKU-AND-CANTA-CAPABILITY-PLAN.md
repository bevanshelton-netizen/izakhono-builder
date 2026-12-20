# Shizuku and Canta capability plan — IZAKHONO DEVICE COMMAND

## Product decision

Build an independent IZAKHONO-owned Android package-management product that combines:
- Canta-style application inventory, review, disable/enable and uninstall workflows.
- Shizuku-style optional elevated execution through an owner-started Shizuku/Sui service.
- IZAKHONO's approval queue, protected-package policy, device identity and audit model.

No Canta or Shizuku branding, logos, artwork or proprietary assets are copied. Their documented capabilities inform the feature requirements only.

## Capability matrix

| Capability | Standard Android path | Shizuku/Sui path | Control |
|---|---|---|---|
| Installed-app inventory | Yes, subject to package visibility | Optional | Read-only |
| Package classification and review | Yes | Not required | Read-only |
| Open Android uninstall confirmation | Yes | Not required | Owner confirms in Android |
| Disable eligible package | Not generally available to a normal app | Optional, when granted privilege supports it | Explicit owner approval |
| Re-enable a disabled package | Limited | Optional, when granted privilege supports it | Explicit owner approval |
| Uninstall user app | Android system UI | Optional future typed operation | Explicit owner approval + OS/privilege gate |
| Bulk review | Yes | Not required | Preview each package; no silent batch |
| Remote device control | Not yet enabled | Not yet enabled | Signed command + approval + replay defence |

## Shizuku integration rules

1. Shizuku is optional. Core inventory and user-mediated uninstall continue without it.
2. The owner must start Shizuku or Sui and grant DEVICE COMMAND's permission explicitly.
3. The app checks binder availability, permission state and service liveness before offering advanced actions.
4. Use a typed AIDL UserService adapter. Do not use deprecated text-based newProcess as the execution foundation.
5. The service accepts only package identifiers and a small enum of supported operations. It never accepts arbitrary shell text, paths, URIs, intents or executable names.
6. Validate package syntax and deny the protected Android, Google, telephony, security and Samsung components before crossing the privilege boundary.
7. Re-check the target and action immediately before execution; return a structured result and audit outcome.
8. Shizuku's effective privilege may be ADB (UID 2000) or root/Sui (UID 0). ADB permissions vary by Android version, so unsupported actions must fail closed.
9. Shizuku started through Wireless Debugging on Android 11+ can be started on the device itself. Shizuku may need to be restarted after reboot; DEVICE COMMAND does not claim persistent privilege.
10. No action is retried automatically after an ambiguous result.

## Approval and recovery

- Personal-device owner approval is explicit and per action.
- Corporate-managed deployments may add a separate approver and Android Enterprise policy.
- Disable operations must have a paired re-enable/recovery path and a clear warning about app dependencies.
- Bulk operations are a sequence of individually reviewed actions, not one unchecked privileged command.
- The first Shizuku increment is local-only. Remote dispatch remains disabled until device credential authentication, signed command envelopes, expiry, nonce/replay protection, revocation and append-only audit are implemented and tested.

## Delivery order

1. Complete secure device pairing and Android build acceptance.
2. Shizuku provider, permission-state handling and read-only UserService AIDL handshake (CI passed in draft PR #1092).
3. Add disable/enable UI with per-package owner confirmation and protected-package regression tests (implemented in the current draft increment; CI pending).
4. Add safe bulk review (review only), recovery guidance and central audit integration after FORTRESS/NODE01 acceptance.
5. Implement device-authenticated signed remote commands only after the full security gate passes.

## Current status

The repository contains the approval-first policy engine, Android local inventory and user-mediated uninstall prototype, RSA-3072 Keystore identity, encrypted credential store, pairing API primitives and PostgreSQL pairing adapter work in draft PR #1090. The owner-initiated Android pairing client is being added and CI now compiles the Android module. The Shizuku provider, permission request and read-only runtime identity handshake passed CI in draft PR #1092. A typed AIDL package-state method and owner-confirmed disable/re-enable controls target only non-system, non-protected user apps. A local AES-GCM audit trail records attempts and before/after package states using an Android Keystore key. CI is running for the current audit increment. Bulk execution, remote commands and live deployment remain unimplemented.
