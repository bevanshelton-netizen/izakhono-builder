# FORTRESS ONION CYCLE

FORTRESS is never permanently finished. It continuously examines the IZAKHONO security fabric from the outside inward, then returns to layer 1 and repeats.

## Twelve layers (outside → inside)
1. External exposure — domains, DNS, EDGE, public endpoints and attack surface.
2. Network protection — segmentation, firewall rules, service communication and default-deny.
3. Infrastructure integrity — software runtimes, provisioning, configuration and NODE01–NODE04.
4. Identity and access — owner authority, administrators, customers, service identities and MFA.
5. Application security — APIs, web applications, validation, sessions and dependencies.
6. Data protection — PostgreSQL, object storage, encryption, tenant isolation and retention.
7. Secrets and cryptography — signing keys, certificates, secret custody, rotation and revocation.
8. Software supply chain — source integrity, dependencies, build provenance and release verification.
9. Monitoring and intelligence — GUARDIAN, event correlation, vulnerability intelligence and alerts.
10. Incident response — investigation, containment, authorised remediation and recovery.
11. Continuity and resilience — backups, restoration, disaster recovery and service continuity.
12. Governance and assurance — audit evidence, compliance, independent testing and accountability.

## Mandatory lifecycle
DISCOVER → INSPECT → TEST → REMEDIATE → RETEST → VERIFY → RECORD EVIDENCE

A layer requires inspection evidence, test evidence and a passing retest recorded after the latest inspection, test or remediation before verification. Every finding must be resolved for a VERIFIED status. Risk acceptance requires OWNER approval evidence; every unresolved non-critical finding must be explicitly marked RISK_ACCEPTED, and critical findings must be resolved. Reopening a layer invalidates its prior retest and clears its prior verified/risk-accepted marker so fresh evidence is mandatory.

## Repeat and re-open
- Work proceeds from layer 1 through layer 12; each layer must be verified or formally risk-accepted before advancing.
- After layer 12, the orchestrator persists the completed cycle and immediately creates cycle N+1 at layer 1. The next-cycle identifier is deterministic, so retries after interrupted execution recover the same next cycle rather than creating duplicates.
- GUARDIAN signals are verified with Ed25519 against a tenant-scoped active-key provider and a dedicated GUARDIAN service identity. Valid signals reopen only explicitly affected layers, attach signal evidence and move the current pointer back to the earliest affected layer. Duplicate signal IDs are rejected. GUARDIAN does not perform remediation.
- Dependency or change-impact findings may reopen any affected layer. Reopened layers must be inspected and retested.
- Completed cycle records are immutable; evidence history is retained.
- The cycle engine authorizes no destructive tests, production mutations or automated remediation. Existing FORTRESS policy, tenant-scoped authorization, audit, approval and recovery gates remain mandatory.

## Production boundary
The cycle engine, orchestrator, PostgreSQL persistence adapter, role-scoped authorization gate and GUARDIAN signature-verifier contract are implemented as source components. Source code is not proof of a configured production database, running scheduler, live scanner, key custodian or connected GUARDIAN event stream. Production activation requires provisioning and verifying the least-privilege database role, applying the migration through IZAKHONO migration authority, binding the trusted GUARDIAN verifier, configuring recurring execution, and validating audit, recovery and release approvals on IZAKHONO infrastructure. Evidence digests alone do not prove authenticity.
