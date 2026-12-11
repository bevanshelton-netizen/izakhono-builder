# IZA RIDE — Malware scanning and NAV evidence gate

## Data flow

1. The trusted server allocates an opaque UUID for each document and submits that UUID as the evidence reference in the provider registration. The registry creates one evidence record per declared driver/vehicle document, scoped to entity, provider and subject, with status `PENDING`.
2. The trusted server-side evidence service calls `putEvidence` with that same preallocated `vault_ref`; it validates file type/size, hashes the original bytes, and calls the injected `scanEvidence` function **before encryption**.
3. The scanner must inspect the original bytes and return a signed attestation:
   `{ vault_ref, sha256, status: "CLEAN", scanned_at, signature }`.
   The signature is HMAC-SHA256 over `vault_ref|sha256|status|scanned_at` using the dedicated scanner-attestation secret. Attestations must be recent (maximum 24 hours) and are verified with constant-time comparison.
4. Only a valid CLEAN result allows the adapter to proceed with encryption and Core upload. Missing scanner, infected file, scanner error, bad signature, wrong hash or stale result fails closed. When no scanner callback is configured, the object may be stored encrypted as PENDING but cannot be retrieved or used for activation.
5. The trusted server-side integration posts the reference, original SHA-256 and scanner result to the NAV registry route:
   `POST /v1/providers/{provider_id}/evidence/{evidence_ref}/scan-result`.
   It authenticates using the dedicated `scanner` HMAC role. The body includes `entity_id`, `sha256`, `status` (`CLEAN`, `INFECTED`, or `ERROR`) and configured `scanner_ref`.
6. NAV records the result in an append-only audit trail. Provider eligibility checks every registered evidence reference. Anything not CLEAN, or without a hash, keeps the provider in SAFE_HOLD.
7. A reviewer still performs the independent identity, licence, insurance, operating-authority and vehicle checks. A clean malware scan is not proof that a document is genuine, current, legally sufficient or belongs to the subject.

## Separate credentials

- Scanner-attestation secret: used only to sign the file-level scan attestation verified by the evidence vault.
- Scanner API HMAC secret: used by the scanner service to authenticate to the private NAV registry route.
- Reviewer HMAC secret: separate and never shared with the scanner.
- Registry, dispatch, ingress, policy and worker credentials remain separate.

The scanner route binds the scanner identity to `IZA_RIDE_SCANNER_ID`. The HMAC role secret is configured as `IZA_RIDE_SCANNER_HMAC_SECRET`. Do not expose either secret to provider or driver clients.

## Operational limits

The code now provides the callback contract, authenticated result-recording route and fail-closed registry gate. It does **not** provision or run an antivirus engine, scanner container, Core service account, secrets, or production adapter. The injected scanner must be independently selected, configured, patched and tested. It must not return CLEAN on timeout, unsupported formats, encrypted/locked documents, or scanning errors. No manual CLEAN overrides.

## Current status

Source and tests only. No live scanner or secure evidence upload route is connected. Provider evidence remains PENDING until a trusted scanner service reports a valid result through the authenticated route. Real provider activation remains blocked.


## Local ClamAV adapter (source added; daemon not provisioned)

`clamav-evidence-scanner.mjs` implements the ClamAV daemon INSTREAM protocol using a loopback-only TCP connection. It accepts the original file bytes, enforces the existing 8 MiB ceiling, computes SHA-256 itself, and returns an HMAC-signed attestation. A ClamAV `OK` response becomes `CLEAN`; a `FOUND` response becomes `INFECTED`; unavailable, timed-out, malformed or unknown responses throw and therefore fail closed.

Example server-side wiring:

```js
import { createClamAvEvidenceScanner } from './clamav-evidence-scanner.mjs'
import { createCoreEvidenceVault } from './core-evidence-vault.mjs'

const scanEvidence = createClamAvEvidenceScanner({
  host: '127.0.0.1',
  port: 3310,
  timeoutMs: 15000,
  attestationSecret: process.env.IZA_RIDE_EVIDENCE_SCANNER_HMAC_SECRET,
})
const vault = createCoreEvidenceVault({
  baseUrl: process.env.IZA_RIDE_CORE_URL,
  project: 'iza-ride',
  projectKey: process.env.IZA_RIDE_CORE_PROJECT_KEY,
  serviceEmail: process.env.IZA_RIDE_CORE_SERVICE_EMAIL,
  servicePassword: process.env.IZA_RIDE_CORE_SERVICE_PASSWORD,
  encryptionKey: process.env.IZA_RIDE_EVIDENCE_ENCRYPTION_KEY,
  scanAttestationSecret: process.env.IZA_RIDE_EVIDENCE_SCANNER_HMAC_SECRET,
  scanEvidence,
})
```

The daemon itself must be installed, patched, configured with current signatures, bound only to loopback, supervised and monitored on the owner-controlled runtime. The scanner HMAC secret must be provisioned outside source control. This module does not install ClamAV, start a daemon, provision secrets, create Core resources, or post registry results. The registry result must only be recorded after the encrypted object upload succeeds, so a failed upload cannot leave an evidence reference falsely eligible. `nav-scan-result-bridge.mjs` now supplies the source-level post-upload bridge: it accepts only the encrypted CLEAN receipt returned after Core confirms upload, independently verifies the file-level HMAC attestation, then signs a separate scanner-role HMAC request to NAV. The bridge sends the original scan timestamp, and the registry stores that timestamp (not the later receipt time), so delayed posting cannot refresh an old scan. `test_nav_scan_result_bridge.mjs` covers valid request signing, forged attestation rejection, pending/unencrypted receipt rejection and registry failure. The caller must first register the returned `vault_ref` as the matching NAV evidence reference, then call `recordCleanEvidence(receipt)`; if registry posting fails, the stored document remains ineligible and must be reconciled, never manually cleared.
