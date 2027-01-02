# J.A.R.V.I.S. release-specific owner approvals

This module adds a separate approval record for an immutable HOST/EDGE release. It does not replace the general JARVIS proposal ledger.

## What is bound into an approval

Each approval proposal records the exact tenant and platform, immutable release ID and SHA-256 digest, separate execution-host ID, HOST evidence reference and canonical SHA-256 digest, EDGE evidence reference and canonical SHA-256 digest, proposer, expiry and decision state. An approval is valid for no more than 24 hours.

The decision endpoint requires an authenticated, active FORTRESS OWNER principal scoped to the same tenant and platform. Approval decision, state transition and immutable event are written in one D1 batch. The database also rejects pre-approved inserts, changes to immutable release/evidence bindings, decisions without a matching unexpired proposal, mismatched state transitions, and events that do not match the exact proposal or decision. Approval records cannot be deleted; decision rows and event rows reject UPDATE and DELETE. Repeated, stale, expired, cross-scope and ambiguous decisions fail closed.

The internal verify method returns an approval only when exactly one unexpired approved decision matches every release and evidence field. It is designed to satisfy the FORTRESS release authority's ownerApprovalVerifier interface. The signing service independently re-verifies the approver's OWNER authority before signing.

## Runtime boundary

The module requires an injected D1 database with atomic batch support and a trusted ownerAuthority.authenticate(request, scope) adapter that returns an authenticated, active OWNER principal with exact tenant/platform scope. The adapter receives the requested tenant, platform and action so it can enforce platform membership rather than merely echoing caller-supplied scope. The current FORTRESS Identity token/session response carries tenant and role claims but does not itself establish platform membership; a trusted platform-authorization policy must be connected. The repository's current generic JARVIS approvals route supplies only a boolean ownerAuthorized result and is not silently treated as this stronger identity contract.

This PR adds source, schema and tests only. It does not wire the new route into the Builder worker, run the migration against any production database, configure the currently placeholder D1 binding, deploy an identity service, or enable release signing. A production integration still needs verified D1 configuration, trusted identity adapter, route wiring, authoritative HOST/EDGE evidence resolvers, production signing-key provider and durable FORTRESS audit integration.

NODE01 remains software infrastructure. The execution host is a distinct field and cannot be substituted for NODE01.
