# IZA RIDE — Encrypted evidence vault adapter

## Owned-first storage decision

**Owned-first requirement:** use the existing IZAKHONO Core private object-storage service if its authenticated API and project contract can be verified. Do not create a new Supabase project, third-party bucket, or public upload endpoint for this workflow. The Core source/API contract was not discoverable in the accessible repository during this audit, so the endpoint paths below are provisional adapter assumptions—not verified production API documentation. Do not provision or connect the adapter until the Core owner/runtime source, route handlers, auth model, storage ownership rules and backup contract have been inspected.

Core storage is private and owner-scoped. IZA RIDE must use a dedicated service account inside a dedicated Core project named `iza-ride`. The service account is the sole owner of evidence objects; its credentials and access token stay server-side. Drivers, providers and ordinary app users never receive this session.

## Adapter behavior

`core-evidence-vault.mjs` is a server-side adapter prototype. Its assumed Core v0.2 route contract is unverified:

- Signs in through Core's existing `/v1/auth/iza-ride/signin` endpoint using environment-provided service credentials.
- Uploads to Core's existing `/v1/storage/iza-ride/iza-ride-evidence/...` API.
- Encrypts each file with AES-256-GCM before upload. The encryption key is a 32-byte base64url secret.
- Uses a fresh 96-bit nonce per object and an authentication tag.
- Binds ciphertext authentication to project, entity, provider, subject, evidence type, content type and opaque vault reference. Cross-entity/provider/subject reuse fails authentication.
- Uses opaque UUID object names and a scope-derived path segment; no names, ID numbers, registration numbers or filenames appear in storage paths. A trusted server may preallocate the UUID and place it in the provider registration before upload, then pass the same `vault_ref` to `putEvidence`; absent a supplied reference, the vault generates one.
- Accepts PDF, JPEG and PNG only, validates file signatures and enforces an 8 MiB maximum.
- Returns a hash and evidence reference, not file contents.
- Supports an injected server-side malware scanner callback before encryption. Only a valid signed CLEAN attestation permits a clean receipt; scanner absence leaves the evidence PENDING.
- Requires a signed, recent malware-scan attestation before evidence can be read back.
- Supports scope-bound deletion.

## Required server secrets

- `IZA_RIDE_CORE_URL` — HTTPS URL of the existing IZAKHONO Core runtime.
- `IZA_RIDE_CORE_PROJECT_KEY` — browser-style project key used only server-side by this adapter.
- `IZA_RIDE_CORE_SERVICE_EMAIL` and `IZA_RIDE_CORE_SERVICE_PASSWORD` — dedicated non-human service account credentials.
- `IZA_RIDE_EVIDENCE_ENCRYPTION_KEY` — random 32-byte base64url key, stored outside source control.
- `IZA_RIDE_EVIDENCE_SCANNER_HMAC_SECRET` — separate secret shared only with the malware-scanning service.

Never put any of these secrets in the driver radio client, provider portal, repository, build artifacts or browser environment variables.

## Controlled Core provisioning sequence

1. Confirm the existing IZAKHONO Core runtime and persistent storage are healthy and backed up.
2. Create/ensure the isolated Core project `iza-ride` using the existing Core admin route. Keep its public key server-side for this adapter.
3. Temporarily enable signup only for the one dedicated service account. Create that account with a unique mailbox and high-entropy password.
4. Immediately call the existing admin `ensure=true` operation with the same project key and `allow_signup=false`. Verify public signup is disabled.
5. Do not create ordinary driver/provider accounts in the evidence-storage project.
6. Provision encryption and scanner secrets in the approved owner-controlled secret store; never commit them.
7. Test service-account object ownership, cross-user denial, backup and isolated restore before any real documents are accepted.

This sequence is documented, not executed. No project, account, secret, bucket or live storage resource was created by this source change.

## Malware scanning and release hold

Uploads are stored encrypted and are marked `PENDING`. Retrieval requires an HMAC attestation with:
- the exact opaque vault reference;
- the original file SHA-256;
- status `CLEAN`;
- scan timestamp no more than 24 hours old; and
- HMAC-SHA256 signature using the separate scanner secret over `vault_ref|sha256|status|scanned_at`.

The adapter rejects missing, expired, mismatched or invalid attestations. There is no scanner connected yet, so no uploaded evidence can be cleared for reviewer retrieval through this adapter. Do not issue a clean attestation manually as a substitute for malware scanning.

## Remaining production gates

- Integrate the adapter with authenticated provider upload and reviewer routes; the current adapter is a library, not a public HTTP API.
- Connect and independently validate the malware-scanner implementation, then provision its separate attestation and registry HMAC credentials.
- The NAV registry now records per-document scan outcomes and blocks eligibility until every registered evidence reference has a CLEAN result. See [SCANNER-INTEGRATION.md](./SCANNER-INTEGRATION.md).
- Link vault references to the provider/driver/vehicle registry with append-only audit events.
- Define retention, lawful basis, access logging, deletion and incident-response procedures under POPIA.
- Establish encryption-key rotation and re-encryption procedure.
- Confirm Core runtime health, service account provisioning, storage capacity, backups and isolated restore.
- Verify upload limits through the full reverse proxy and Core runtime.
- Obtain qualified legal/privacy review before collecting real identity or vehicle documents.

**Status: source and mocked automated adapter tests only. The Core endpoint/auth contract is unverified; no live Core integration test has been performed. Not connected, not provisioned, not deployed, not approved for real documents.**
