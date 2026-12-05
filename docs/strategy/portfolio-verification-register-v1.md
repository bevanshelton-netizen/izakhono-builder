# IZAKHONO Portfolio Verification Register — v1

**Assessment date:** 2026-12-05  
**Purpose:** Evidence-led internal delivery register. This is a repository-level assessment, not a certification, deployment record or public availability statement.

## Status definitions

- **DESIGNED:** concept, requirements or architecture are documented.
- **BUILT:** implementation is present in source or a test environment.
- **VERIFIED:** defined acceptance tests have passed for a stated scope and environment.
- **LIVE:** production service is reachable and operating with support, monitoring, recovery and rollback arrangements.
- **ALPHA / RESTRICTED:** limited testing only; not approved for general commercial use.

A product can contain features at different states. Never infer product-wide readiness from one passing workflow.

## Observed portfolio evidence

| Product / capability | Repository evidence observed | Current evidence-based assessment | Blocking proof / next gate |
|---|---|---|---|
| IZAKHONO BUILDER | `bevanshelton-netizen/izakhono-builder`; README describes application factory, control plane, owned-first HOST path and NODE01 logical software identity | BUILT in repository; production runtime not established by this assessment | Prove eligible execution host, owned runtime registration, backup/restore, TLS, release and end-to-end acceptance |
| IZAKHONO HOST / NODE01 | HOST architecture docs, sovereign-host compose/bootstrap files, runtime-fabric adapters and deployment workflows exist in Builder | Architecture and implementation artifacts present; no live host proven here | Host must register, pass security/preflight, prove public reachability, monitoring, recovery and rollback. NODE01 remains a logical software identity, not hardware |
| CONNECTA | CONNECTA CI, engine, promotion and owned-runtime certification workflows plus product source exist in Builder | BUILT in repository; production launch not proven | Complete end-to-end social journeys, moderation/report/appeal tests, privacy and security review, runtime certification and production health evidence |
| NEXTRADEFINX | `bevanshelton-netizen/nextradefinx`; README defines multilingual AI financial-market education, market intelligence and paper trading; launch gate checks build and simulation/live-execution boundaries | BUILT in repository; public-live or real trade execution not established | **Security hold:** repository is Public although README and SECURITY-HOLD.md require Private before controlled-beta seed population. Resolve visibility; then complete privacy, security, product and beta acceptance gates. Live execution remains disabled in observed launch contract |
| SHELTON FORTRESS | Private repository `bevanshelton-netizen/SHELTON-FORTRESS`; README describes privacy-first device health, signed heartbeats, Bank Edition Core and plan-only attack validation | ALPHA / RESTRICTED; README explicitly says not approved for commercial production | Authorised endpoint installation, genuine signed telemetry, reboot/update/rollback proof, 72-hour stability, TLS, backup/restore, external security review, code signing, legal/privacy approval and customer acceptance |
| EDU-BUILD ECD360 | Private repository `bevanshelton-netizen/edubuild-ecd360`; README documents multi-centre ECD operations, learning, safeguarding, finance, parent access, APIs and integrations | BUILT in repository; pre-production according to README | Corrected Shop Books verification contract and complete container, health, rehearsal and owned-infrastructure gates; validate privacy and safeguarding in target deployment |
| IZAKHONO STUDIO / creator and marketing capabilities | Builder tree contains creator-studio apps and marketing-stack workflows | Source artifacts exist; product-wide readiness and live distribution not established | Identify canonical product entry point, test generation/edit/export/publishing, rights controls, security and owned deployment |
| IZAKHONO MARKET | No standalone product repository or independently verified live service identified in this inventory | NOT YET VERIFIED | Locate canonical implementation; verify seller onboarding, listings, order lifecycle, fulfilment, refunds, payments and consumer protections |
| IZAKHONO WORLD | No standalone product repository or independently verified live service identified in this inventory | NOT YET VERIFIED | Locate canonical implementation; verify editorial workflow, sourcing, corrections, rights, timestamping, moderation and distribution |
| IZAKHONO NETWORK | Network-related CI and connect-control artifacts exist in Builder; no independently verified production connectivity service identified | PARTIAL SOURCE EVIDENCE; NOT LIVE-VERIFIED | Identify exact service scope and provider integrations; test availability, security, performance, support and resilience |
| IZAKHONO BANK | Digital-finance and institutional go-to-market artifacts exist in Builder; no licensed bank or production banking service verified | STRATEGY / INTEGRATION ARTIFACTS ONLY | Use authorised financial institutions and payment partners unless/until the relevant IZAKHONO entity obtains required authorisations; complete legal, risk, safeguarding and reconciliation gates |

## Immediate priorities

1. Resolve the NEXTRADEFINX public/private mismatch before adding controlled-beta seed data or sensitive material. The connected GitHub integration used for this assessment can read repository metadata and files but does not expose a repository-visibility update action. No setting has been changed.
2. Confirm a secure, reachable IZAKHONO-owned execution host. Do not create billable infrastructure without explicit approval of the exact costs.
3. Finish CONNECTA's real user journeys and owned-runtime certification before public launch claims.
4. Close FORTRESS Alpha evidence gates before any commercial-security claims.
5. Close EDU-BUILD ECD360 pre-production gates, with particular care for child, guardian, safeguarding and financial data.
6. Locate and map canonical implementations for MARKET, WORLD, NETWORK and BANK before creating duplicate projects.

## Release evidence required for every public product

Record: canonical repository and owner; product owner; release commit; deployment environment; date; automated and manual test results; security/privacy/accessibility review; operational owner; support route; backup/restore and rollback evidence; known limitations; regulatory status where applicable; and explicit public availability.

## Claim and governance boundaries

- A repository, README, CI workflow, preview build or deployment manifest does not prove a live production service.
- A passing build is not an end-to-end acceptance test.
- Paper trading and financial education are not live brokerage or investment execution.
- IZAKHONO BANK must not be described as a licensed bank without the relevant authorisation.
- FORTRESS Alpha must not be marketed as production-grade protection before independent validation.
- EDU-BUILD ECD360 must protect child and guardian data with tenant-scoped access, least privilege and safeguarding controls.
- Ubuntu Folk Creativity Economics of South Africa remains a separate organisation and is not an IZAKHONO division.
