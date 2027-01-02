# ALLSPORT TOURS — IZAKHONO-Native Integration Map

**Status: SOURCE-LEVEL INTEGRATION PLAN / PRODUCTION BINDINGS UNVERIFIED**

This document records the native IZAKHONO products that AllSport must integrate with. It does not assert that any runtime, database, identity authority, network route or storage service is currently deployed or reachable.

## Integration ownership

| AllSport requirement | IZAKHONO system of record | Current evidence and boundary |
|---|---|---|
| Private application hosting and same-origin API | IZAKHONO HOST | Native control-plane/runtime source and owned compose baseline exist. A verified AllSport private route, deployment identity, TLS, health, monitoring and rollback evidence are still required. |
| Public DNS, TLS, ingress and routing | IZAKHONO EDGE through HOST adapters | Source architecture and acceptance contracts exist. Independent DNS delegation, public routing, TLS, WAF and rollback acceptance remain required. |
| Staff identity, tenant membership, roles, session revocation | FORTRESS / approved IZAKHONO AUTH | The current FORTRESS Identity reference Worker emits HS256 Creator-audience tokens. AllSport currently requires RS256 with an AllSport-specific audience. This is a hard compatibility blocker; do not weaken verification or reuse the Creator audience. |
| PostgreSQL persistence and tenant isolation | IZAKHONO DATA / HOST PostgreSQL service | HOST's owned compose baseline includes PostgreSQL, but no selected live AllSport database, connection binding, migrations, TLS and restore evidence are verified. |
| Supplier evidence and customer travel documents | IZAKHONO HOST object storage / MinIO-compatible adapter | Owned storage is included in the HOST baseline. No AllSport bucket, access policy, encryption, retention or restore evidence is verified. |
| Shared rate limiting | FORTRESS / EDGE security service | AllSport's current process-local limiter is not sufficient for multi-instance production. A shared bounded limiter and abuse tests are required. |
| Build, release and infrastructure provisioning | THOR → shared IZAKHONO Provisioner → HOST runtime adapters | Existing source contracts define the separation and evidence-bound release sequence. No production AllSport release is authorised by those source contracts alone. |
| Software task execution | NODE01 Agent Fabric | Code-level orchestration exists. NODE01 remains a logical software identity; production runtime evidence and service bindings must be independently established. |
| Payment collection and reconciliation | AllSport iKhokha adapter | iKhokha is the preferred gateway. Merchant verification, signed webhook, idempotency, reconciliation, refund and settlement acceptance are not yet established. |

## Required identity resolution

Do not adapt AllSport by accepting HS256 alongside RS256, changing the audience to izakhono-creator, or trusting an unsigned/caller-supplied role. Preserve AllSport's strict RS256 verifier until an authorised native issuer contract is available.

The approved issuer contract must specify:
- RS256 signing and a trusted public-key/JWKS distribution mechanism with key rotation;
- exact issuer and the dedicated allsport-tours audience;
- subject, tenant ID, role and token identifier claims;
- short access-token lifetime and live session/revocation semantics;
- tenant-user-role binding against authoritative IZAKHONO data;
- fail-closed behaviour when identity or revocation checks are unavailable;
- audited user provisioning, role changes and deactivation.

An adapter is acceptable only if it preserves these properties and is independently security-tested. Do not create a second identity authority for AllSport.

## Deployment and acceptance sequence

1. **Inventory** — identify the actual HOST, DATA, FORTRESS and EDGE service versions, endpoints, ownership, runtime location, operators and current health evidence.
2. **Identity** — resolve the RS256 issuer contract and prove login, tenant binding, role enforcement, key rotation and immediate revocation.
3. **Data** — provision a dedicated AllSport database through the approved IZAKHONO DATA/HOST path; apply ordered migrations; verify TLS, RLS, tenant isolation, backup and isolated restore.
4. **Storage** — provision private evidence/document storage with tenant-scoped access, encryption, size/type controls, malware scanning, retention and restore evidence.
5. **Network** — create a private same-origin HOST route; verify EDGE policy, TLS, WAF, rate limiting, health checks and rollback without opening public booking.
6. **Operations** — run staff-only enquiry, supplier prospect, booking and audit workflows with least-privilege roles; test denied access and partial service failures.
7. **Payments** — complete iKhokha merchant and webhook verification, replay/idempotency tests, reconciliation, refund and settlement tests in the approved test environment.
8. **Legal and customer acceptance** — approve the privacy notice, legal operator/contact details, retention and cross-border processing; test customer accounts, document handling and booking acceptance.
9. **Promotion** — require an immutable release identity, exact-scope approval, Provisioner plan, deployment evidence, independent application acceptance, backup/restore evidence and tested rollback.

## Current safety posture

Until every applicable gate is evidenced:
- public booking and customer account access remain disabled;
- payments and payment webhooks remain disabled;
- customer document upload remains disabled;
- supplier prospects must not be represented as verified suppliers;
- no external hosting provider is introduced as a substitute for IZAKHONO HOST;
- no production database, DNS, legal, payment or customer-data changes are authorised by this integration map.

Passing CI validates source code and tests only. It does not satisfy runtime acceptance.
