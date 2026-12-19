# DEVICE COMMAND — technical architecture and security contract

## Trust boundaries

- **Owner/admin console:** authenticated through FORTRESS; tenant and device scope derived from trusted server-side identity, never client-supplied role claims.
- **Android companion:** registered device identity with revocable, short-lived credentials; private keys held in Android Keystore where available.
- **Control plane:** accepts typed operations only. No remote shell, arbitrary intent dispatch, arbitrary APK installation, accessibility abuse or silent surveillance.
- **Android OS:** final authority for permissions, package installation/removal, Device Owner policy and user confirmation.

## Core entities

- `organisations(id, name, status)`
- `members(id, organisation_id, role, status)`
- `devices(id, organisation_id, owner_member_id, label, platform, os_version, app_version, status, paired_at, last_seen_at, revoked_at)`
- `device_credentials(id, device_id, credential_hash, created_at, expires_at, revoked_at)`
- `app_inventory(id, device_id, package_name, app_version, is_system, is_updated_system, installer, observed_at)`
- `action_proposals(id, organisation_id, device_id, action_type, payload_json, risk, reason, requested_by, state, created_at, approved_by, approved_at, dispatched_at, completed_at, result_json)`
- `audit_events(id, organisation_id, actor_id, device_id, event_type, subject_id, details_json, created_at, previous_hash, event_hash)`

All tenant-owned records are isolated by organisation. Device tokens are stored hashed, never in plaintext. Audit events are append-only to application roles; sensitive payloads are minimised and secrets are never logged.

## Typed command allow-list

Initial operations: `INVENTORY_REFRESH`, `HEALTH_CHECK`, `APP_OPEN_UNINSTALL_SCREEN`, `APP_DISABLE`, `APP_UNINSTALL_USER`.

No `SHELL_EXEC`, arbitrary package URI, arbitrary APK sideload, arbitrary broadcast/intent, unrestricted file read, microphone/camera capture or background location collection is permitted.

## Policy rules

1. Unknown packages are `review`, never auto-remove.
2. Protected packages cannot be targeted.
3. Direct system-app changes are blocked in the consumer profile.
4. Destructive/disruptive actions start in `pending_approval`.
5. Only the device owner or authorised organisation admin can approve.
6. Personal devices allow the authenticated owner to approve their own action; commercial organisations may enforce requester/approver separation through a dual-control policy.
7. Dispatch requires an approved proposal and matching enrolled device.
8. Companion revalidates the command signature, device ID, expiry, policy version and local permission before execution.
9. User-mediated operations must record `user_declined` when declined; no retry loop or coercive prompt.
10. Revocation immediately blocks further control-plane requests; offline devices reject expired commands.

## Device profiles

- **Personal / BYOD:** user-consented companion, inventory limited to declared purpose, user-mediated app changes, Shizuku optional and locally enabled by the owner.
- **Corporate managed:** Android Enterprise enrolment with explicit organisation authority and documented Device Owner provisioning; policy changes remain visible and auditable.

## Release gates

- FORTRESS auth and organisation-scoped authorisation tests.
- Pairing entropy, one-time use, expiry, rate limiting and credential rotation tests.
- Signature verification, replay protection and command expiry tests.
- Android API-level/OEM compatibility matrix including Samsung One UI.
- Protected package regression suite.
- Data minimisation, export, retention and device revocation tests.
- Security review and signed release provenance.
- Physical-device acceptance on the Galaxy S24 Ultra before calling that model supported.
