# NAV Provider Qualification API

This is a NAV-owned provider qualification service, separate from IZA RIDE Control Station's internal assignment registry.

## Persistence and network
- Python standard library HTTP server and SQLite WAL database.
- SQLite database lives on the dedicated `nav-provider-db` persistent Docker volume.
- Service listens on the private NAV backplane; only NAV edge may proxy it.
- No document bytes are accepted or stored here. The service stores evidence metadata and SHA-256 references; encrypted evidence storage and malware scanning remain separate integrations.

## Signed requests
Every POST uses HMAC-SHA256 over:
`timestamp.nonce.METHOD.path.sha256(raw_body)`
Headers: `X-IZAKHONO-Client`, `X-IZAKHONO-Timestamp`, `X-IZAKHONO-Nonce`, `X-IZAKHONO-Signature`.
Secrets are role-specific, at least 32 characters, and must be provisioned through the private runtime secret manager. The service rejects stale timestamps, replayed nonces, malformed bodies and oversized requests.

## Roles and lifecycle
- `registration`: register a provider and submit evidence metadata.
- `scanner`: submit CLEAN / INFECTED / ERROR scan outcomes.
- `reviewer`: approve/reject evidence and activate or suspend each requested service category independently; provider-wide suspension remains available.
- `dispatch`: perform a fresh eligibility check for a provider, entity and category.

Activation requires provider-subject evidence bound to that exact provider, with every provider-level item CLEAN, APPROVED and unexpired. Driver/vehicle evidence is separately scoped and cannot activate a provider. A reviewer must activate each requested category separately; activation in Standard does not activate Airport, Executive, Shared, Access or Business. A category can be suspended independently, or the whole provider can be suspended immediately. Eligibility is checked live and is not cached. Existing records are backfilled into category-level review state.

## API
- `GET /healthz` — readiness remains HTTP 503 until all four independent role secrets are at least 32 characters and distinct.
- `POST /v1/providers/register`
- `POST /v1/providers/{provider_id}/evidence`
- `POST /v1/providers/{provider_id}/evidence/{evidence_ref}/scan-result`
- `POST /v1/providers/{provider_id}/reviews/{evidence_ref}`
- `POST /v1/providers/{provider_id}/activate` — JSON body requires `service_category`.
- `POST /v1/providers/{provider_id}/suspend` — optionally pass `service_category` to suspend one category, or omit it for provider-wide suspension.
- `POST /v1/providers/{provider_id}/suspend`
- `POST /v1/providers/{provider_id}/eligibility`

This is a first implementation foundation, not a claim of production readiness. Before launch add formal schema migrations, key rotation and vault integration, subject-level completeness policy per provider class, operational backup/restore tests, external security review and full end-to-end NAV/IZA RIDE integration tests.
