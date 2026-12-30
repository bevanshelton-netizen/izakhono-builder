# IZAKHONO FORTRESS SECURITY™

Authorized defensive vulnerability discovery, remediation planning, retesting, verification and security-history platform.

## Purpose

FORTRESS SECURITY is the defensive scanning layer of the IZAKHONO security fabric. It inspects explicitly authorized assets, identifies exposed services and high-confidence configuration weaknesses, produces explainable findings, and verifies remediation after changes.

**Flow:** `AUTHORIZE → DISCOVER → ASSESS → PRIORITIZE → REMEDIATE → RESCAN → VERIFY → EVIDENCE`

## Persistent security history

The v1.4 persistence layer stores every completed scan under a timestamped record, the current remediation ledger, and evidence digests for traceability. This enables later comparisons and regression detection.

`FileFortressStore` is the local/owned-node reference implementation. Storage is deliberately behind a small interface so an IZAKHONO-owned database, object store, or encrypted security vault can replace it without changing scanner logic.

## Safety boundary

- Scans require `FORTRESS_AUTHORIZED_SCAN=1`.
- Every target must be explicitly listed in the scan scope.
- No credential guessing, password spraying, exploit execution, destructive testing, persistence, malware, or unauthorized target discovery.
- The implementation uses safe TCP connection checks and HTTP/TLS inspection only.
- Findings are evidence-backed signals and are not proof of compromise.

## v1 checks

- HTTP security headers
- HTTP TRACE exposure
- exposed `phpinfo.php`
- exposed `.env` path detection (without retrieving secrets)
- TLS certificate expiry/hostname validation
- common management/database service exposure by explicit port list
- service exposure severity and remediation guidance
- deterministic JSON evidence records via SHA-256 digest

## Lifecycle

`AUTHORIZE → SCOPE → SCAN → STORE → REMEDIATE → RESCAN → VERIFY → STORE → AUDIT`

Production deployment, encryption-at-rest guarantees and multi-tenant isolation are not claimed by this reference store. Those controls must be implemented and verified before production security data is used.

## FORTRESS signing boundary

`src/ed25519-signing.ts` provides a process-local Ed25519 signing adapter for IZAKHONO EDGE DNS zone bundles and signed route configuration. The private key is loaded only from FORTRESS-injected secret environment values; it is never returned by the signer or stored in the repository.

Required secret references:
- `FORTRESS_EDGE_DNS_SIGNING_KEY_ID`
- `FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64` — base64-encoded PEM private key
- `FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64` — base64-encoded PEM public key

The signer verifies that the private/public key pair matches, restricts signing to declared purposes, signs a canonical SHA-256 digest, and exposes only the public key to verification adapters. `createEdgeDnsZoneSignerAdapter(service)` supplies the exact `signBundle` and `resolvePublicKey` callbacks expected by EDGE's `createSignedZoneRevision` service; EDGE never receives the private key. This is software key custody in the FORTRESS process, not an HSM or hardware-backed KMS. Production activation still requires approved secret injection, key rotation/revocation procedures, and an independent custody review.

## Private signing service

The private HTTP adapter is built by this product's Dockerfile and runs from the owned HOST stack with the optional `fortress-signing` profile. It binds only to the internal IZAKHONO network, exposes no host port, and requires a 32+ character API token plus a matching Ed25519 key pair injected at runtime.

Required secret names:
- `FORTRESS_SIGNING_API_TOKEN`
- `FORTRESS_EDGE_DNS_SIGNING_KEY_ID`
- `FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64`
- `FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64`

Start it only after FORTRESS has provisioned these values:
`docker compose -f products/izakhono-host/docker-compose.owned.yml --profile fortress-signing up -d --build fortress-signing`

The signing API supports only the explicit EDGE DNS-zone and EDGE config purposes. It exposes the public key to authorized internal verifiers but never returns or logs the private key. Key custody is currently process-local software custody; production KMS/HSM-backed custody and rotation remain separate hardening gates.
