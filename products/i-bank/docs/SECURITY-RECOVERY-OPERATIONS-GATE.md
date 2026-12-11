# I-BANK — Security, Recovery and Operations Gate

**Document status:** Release-planning baseline  
**Product status:** Non-production prototype  
**Applies to:** I-BANK runtime and its independently deployable I-PAY integration  
**Rule:** This document is not evidence that a control has been implemented, tested or certified. Each gate requires dated evidence and an accountable reviewer before production approval.

## 1. Trust boundaries and protected assets

### Protected assets
- Customer identity and contact data, once a lawful production scope exists.
- Account references, balances, statements and transaction records supplied by an authorised bank.
- Payment intent, provider event, reconciliation and settlement references.
- Consent, complaints, support and audit records.
- Service credentials, signing keys, encryption keys and deployment secrets.
- Build artefacts, container digests, configuration and recovery backups.

### Trust boundaries
1. Public client to I-BANK edge: treat all input as untrusted; enforce TLS, request limits, schema validation, CSRF protections where cookie sessions are used, and abuse controls.
2. I-BANK service to I-PAY: authenticated server-to-server channel, scoped short-lived credentials, signed or mutually authenticated requests, idempotency and strict versioned schemas.
3. I-BANK/I-PAY to sponsor bank or acquirer: separate partner boundary; only approved endpoints and capabilities in the signed agreement; validate webhook signatures, timestamps, replay windows and event ordering.
4. Risk adapter to FORTRESS: minimum necessary data, purpose limitation, explicit consent or other documented lawful basis, bounded reason codes and human review.
5. Operator to control plane: phishing-resistant MFA, least privilege, just-in-time elevation, approval separation and immutable audit.
6. Build pipeline to runtime: pinned dependencies and base-image digests, provenance, secret scanning, signed immutable artefacts and controlled promotion.

## 2. Threat register and mandatory controls

| Threat | Required control / release evidence |
|---|---|
| Credential theft or privilege escalation | Phishing-resistant MFA, least privilege, short-lived scoped secrets, rotation and access review |
| API spoofing, replay or tampering | TLS, service authentication, request signing or mTLS, timestamp/nonce validation, idempotency and replay tests |
| Webhook forgery or duplicate events | Provider signature verification, replay window, durable deduplication, event ledger and reconciliation |
| Injection, path traversal or malformed payload | Strict schema and size limits, safe parameterisation, output encoding, negative tests and independent security testing |
| Cross-tenant or object-level access | Authorisation on every object access, tenant-bound identifiers and automated isolation tests |
| Data leakage through logs or analytics | Redaction, no secrets or full payment credentials in logs, retention limits, no advertising trackers or cross-product profiling |
| Insider misuse | Role separation, approval for sensitive actions, tamper-evident audit and periodic access review |
| Supply-chain compromise | Lockfile review, dependency and secret scans, SBOM, pinned image digest, provenance and signed release |
| Denial of service | Edge rate limits, bounded concurrency and payloads, resource limits, alerting and tested recovery |
| Ransomware or destructive operator error | Isolated encrypted backups, restricted deletion, restore drills and documented recovery objectives |
| Unsafe or unavailable risk service | Fail closed for payment release or route to authorised manual review; no silent bypass |
| Unauthorised regulated activity | Sponsor-bank legal perimeter, product approval, partner certification and release feature flags that default off |

## 3. Data and privacy controls

- Use synthetic data in development, CI and public previews. Never copy production customer records into these environments.
- Classify each production data field, record its purpose and lawful basis, minimise collection and define retention/deletion rules.
- Keep credentials, full card numbers, CVV, PINs and authentication secrets out of browser code, logs, tickets and analytics.
- Encrypt sensitive data in transit and at rest using managed keys; document key ownership, rotation, recovery and revocation.
- Keep I-BANK, I-PAY and FORTRESS datasets logically separated with explicit service contracts and access controls.
- No advertising identifiers, behavioural advertising, sale of risk data or unrelated cross-product tracking.
- Complete a privacy impact assessment and data-flow map before any real customer data is introduced.

## 4. Backup and restore design

### Required backup scope
- Versioned application configuration and deployment manifests.
- Database backups and transaction-log/PITR material, if and when a production database is introduced.
- Encrypted object/file data and required metadata.
- Key-management recovery procedures (never export raw keys into ordinary backups).
- Audit and reconciliation records subject to applicable retention and legal holds.

### Required safeguards
- Encrypted backups in a separate account or security boundary from production.
- Separate backup-admin identities; MFA and approval for deletion or retention changes.
- Immutable or object-locked recovery copies where supported.
- Documented retention schedule, backup frequency, RPO and RTO approved by the business owner and authorised partner.
- Monitor backup completion, integrity and age; alert on missed or failed backups.
- Never treat a successful backup job as proof of recoverability.

### Restore drill acceptance
1. Restore into an isolated clean environment using documented credentials and versioned infrastructure definitions.
2. Verify application startup, schema compatibility, data integrity and audit continuity.
3. Reconcile payment/provider event references against authoritative partner records; do not infer settlement from local intent status.
4. Confirm access controls, secrets rotation, DNS/TLS and monitoring before any traffic switch.
5. Record elapsed recovery time against approved RTO and data loss against approved RPO.
6. Obtain independent reviewer sign-off and retain evidence. No production release until a restore drill passes.

## 5. Availability, failover and incident response

- Define service objectives, RTO/RPO and escalation ownership before production.
- Use health checks that distinguish process health, dependency health and partner connectivity.
- Fail closed for payment release when required controls or authoritative partner services are unavailable.
- Do not automatically fail over payment execution to an unapproved provider or region.
- Maintain tested rollback to the last approved immutable image and configuration.
- Incident runbooks must cover suspected credential compromise, data exposure, fraud spike, provider outage, corrupted deployment, ransomware and failed reconciliation.
- Preserve evidence, contain access, rotate/revoke credentials, notify the authorised bank and affected parties as required by the approved legal/incident plan.
- Test alert routing and on-call contacts; a dashboard without an exercised response path is not operational readiness.

## 6. Deployment and rollback procedure

1. Build from a reviewed commit in CI; pin dependencies and base image by digest.
2. Generate an SBOM; run dependency, secret, static-analysis, container and infrastructure-configuration scans.
3. Review findings; resolve critical/high issues or document an approved, time-bound exception with compensating controls.
4. Sign the immutable artefact and record commit SHA, image digest, SBOM and scan reports.
5. Deploy first to an isolated staging environment with synthetic data.
6. Run smoke, integration, authorisation, tenant-isolation, abuse, backup and restore checks.
7. Obtain engineering, security, privacy, business-owner and authorised-partner approvals as applicable.
8. Promote the exact same digest through a controlled release; never rebuild between approval and production.
9. Verify TLS, DNS, monitoring, access controls and health after promotion.
10. If a release gate fails, stop promotion and roll back to the last approved digest; preserve logs and incident evidence.

## 7. Production release checklist

A production approver must confirm all applicable items with evidence:

- [ ] Sponsor bank/acquirer selected, appropriately authorised, agreement executed and product perimeter approved.
- [ ] Legal/regulatory review completed for the actual customer journey and operating model.
- [ ] Partner credentials provisioned through an approved secret manager; no credentials in repository or client.
- [ ] I-PAY provider integration and end-to-end certification completed; reconciliation and dispute handling tested.
- [ ] FORTRESS integration separately approved; privacy impact, fairness validation and human-review paths completed.
- [ ] Production data model, retention, access and deletion controls approved.
- [ ] Threat model reviewed; penetration test and vulnerability scans completed with findings dispositioned.
- [ ] SBOM, immutable image digest, provenance and release signature retained.
- [ ] Approved runtime identity and execution host binding verified; NODE01 logical identity remains distinct from physical host.
- [ ] DNS, HTTPS, certificates, edge controls and secrets verified in the actual production environment.
- [ ] Backup, restore, RPO/RTO, failover and rollback drills passed with evidence.
- [ ] Monitoring, alerting, incident response, support and complaints processes exercised.
- [ ] Accessibility, customer disclosures and operational support reviewed.
- [ ] Engineering, security, business owner and partner sign-offs recorded.

## 8. Current verified state

As of the current foundation work:
- CI has tested the mock adapters, contract boundaries and prototype runtime.
- The hardened container build and smoke test have passed in GitHub Actions.
- The preview is a demonstration only and uses synthetic data.
- No sponsor bank, production acquirer, live FORTRESS integration or production customer database is connected.
- No verified production runtime binding, backup/restore drill, penetration test, partner certification or production DNS/HTTPS release is claimed.

**Release decision:** NOT APPROVED FOR PRODUCTION. Keep production capabilities disabled until the evidence checklist is completed and formally approved.
