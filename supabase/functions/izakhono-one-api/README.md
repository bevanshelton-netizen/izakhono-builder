# izakhono-one-api source snapshot

This directory is a source-control mirror of the active Supabase Edge Function retrieved from project `yfawrenhudjomhnglfhq` on 2026-12-07.

- Deployed function version: `21`
- Deployed function ID: `973dab36-c67f-4e74-b10d-b7b380394b55`
- Entrypoint: `index.ts`
- Shared helper: `_shared/owner-auth.mjs`
- Provider-reported deployment fingerprint (`ezbr_sha256` metadata): `878c0d50849e4082fa9bcd123809705ea0abaec5fe0389b31cc65534a609c3b5`

## Important controls

- This is a source snapshot only. It does not deploy or modify the live function.
- The live function has platform JWT verification disabled because it performs its own owner/NODE authentication. The matching Supabase config entry records that behaviour. Do not remove or weaken the internal authentication checks.
- Runtime configuration is supplied through Supabase environment variables; no secret values are stored in this repository.
- Review and test this snapshot before any future deployment. Compare the provider source hash after every live change to detect drift.
- Deployment reporting is not independent workload proof. A successful workload must be verified through a separate runtime observation.


## Unreleased source-branch changes

The tracked source branch now contains a proposed API error-classification improvement that is **not deployed** to Supabase:
- invalid/missing owner authentication maps to HTTP 401;
- a verified owner who still needs to link an existing account receives HTTP 409 with the exact claim-form error code expected by the owner UI;
- unverified or mismatched owner identity maps to HTTP 403;
- database/network failures map to a generic HTTP 503;
- malformed JSON maps to HTTP 400;
- unexpected failures map to a generic HTTP 500.

Database error details are no longer returned to callers. Authentication requirements are unchanged. Regression tests and a dedicated GitHub Actions workflow accompany the change. Treat the provider fingerprint above as provenance for the original deployed v21 snapshot only; it is not a fingerprint of the modified branch contents.


## Type-check finding — release blocker

A Deno 2 `deno check` was run against the complete tracked v21 Edge Function. It failed with 199 TypeScript diagnostics distributed through the large deployed snapshot, including implicit-any parameters and existing helper call/signature mismatches. This is broader than the focused error-classification patch and has not been mass-corrected here.

The dedicated CI gate therefore runs the focused Node regression tests only. Full Edge Function type-checking remains an explicit engineering task before any production release; a passing focused test suite must not be interpreted as full Deno type safety.
