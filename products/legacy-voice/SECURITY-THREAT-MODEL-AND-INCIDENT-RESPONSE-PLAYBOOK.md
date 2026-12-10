# LEGACY VOICE — Security Threat Model & Incident Response Playbook

**Classification:** INTERNAL — CONFIDENTIAL — SECURITY DESIGN  
**Status:** Proposed controls and response procedure; not an operational certification or tested incident capability.  
**Scope:** Invitation-only, adult-only synthetic-data pilot.  
**Release rule:** No real family data until the controls, owners, legal requirements and response contacts are approved and tested.

## 1. Security objectives

Protect the confidentiality, integrity, availability, provenance and portability of each family's archive. Preserve contributor control. Prevent one family, administrator, operator or compromised account from accessing another person's restricted material. Ensure that a security incident does not silently become a family-rights or continuity decision.

Security decisions must be deny-by-default, least-privilege, tenant-scoped, auditable and reversible. The browser, email links, family relationships, client-supplied identifiers and hidden URLs are not trust boundaries.

## 2. Assets and trust boundaries

### Highest-sensitivity assets
- Original voice, video, photographs, letters, documents and personal stories.
- Living-person information, family relationships, sensitive narratives and contributor identity.
- Consent records, access grants, private invitations and continuity instructions.
- Account credentials, recovery factors, session tokens, signing keys and service credentials.
- Private object-storage keys, export archives, backups and encryption keys.
- Audit records and restricted support/security case material.

### Trust boundaries
1. Internet and user-controlled devices to the application.
2. Authentication provider to application session and account recovery.
3. Application services to database and object storage.
4. One family tenant to another tenant.
5. Contributor-private material to family-administered collections.
6. Staff/support tooling to customer content.
7. Application to email, scanning, backup, analytics and other processors.
8. Production environment to development, preview and test environments.
9. Primary systems to backups, exports and disaster-recovery systems.

No real family content may be copied into development, preview, analytics, support tickets or test fixtures.

## 3. Threat register

Risk ratings below are initial qualitative design ratings, not measured residual-risk scores. The security owner must validate them against the chosen hosting design and actual controls before pilot approval.

| Threat / abuse case | Initial risk | Required preventive controls | Detection and response |
|---|---|---|---|
| Stolen password, session or recovery channel | Critical | MFA/passkeys; secure recovery; rate limits; session inventory and revocation; step-up authentication for exports, grants and security changes | Alert on unusual login/recovery; revoke sessions and tokens; secure account; investigate access history |
| Invitation interception, forwarding or brute force | High | Random single-use token; store token hash only; bind to intended email, tenant and role; short expiry; atomic consumption; rate limits; neutral email | Alert on repeated failures and unusual acceptance; revoke invite; verify recipient out-of-band |
| Cross-tenant IDOR or query manipulation | Critical | Server-side tenant derivation; immutable tenant ownership; database row policies; resource-level checks; opaque errors; automated negative tests | Alert on cross-tenant denials and anomalous access; suspend affected route/account; investigate all related requests |
| Family administrator abuses authority | Critical | Role ceilings; cannot self-grant contributor content; no permission escalation; contributor veto/restriction; dual approval for exceptional actions | Immutable audit; member complaint route; suspend admin role pending review; preserve evidence |
| Contributor's private content exposed through collection inheritance | Critical | Explicit grants at item/collection scope; strictest-rule precedence; no default descendant inheritance; policy tests | Automated access tests; access log review; revoke grants and signed links; notify affected contributors |
| Support operator or insider browses archives | Critical | No standing content access; just-in-time ticketed access; independent approval; purpose/time limits; session recording where lawful; audited break-glass | Alert on privileged access; immediate revoke; preserve logs; independent investigation |
| Signed media URL leaks through browser history, referrer, logs or chat | High | Very short expiry; narrow object/action scope; no third-party scripts on private pages; Referrer-Policy; redact logs; no analytics capture | Detect unusual download patterns; revoke underlying grant; rotate signing credentials if exposed |
| Malicious upload, parser exploit or malware | High | File allowlist; size limits; MIME sniffing; quarantine; malware scan; safe transcoding sandbox; no inline execution; storage isolation | Quarantine alert; block delivery; isolate worker; assess affected objects and downstream access |
| Export package stolen or generated for wrong scope | Critical | Re-authorise at generation and delivery; scoped export manifest; encrypted package; short-lived delivery; step-up MFA; audit; no shared links | Alert on unusual exports; revoke download capability; assess package contents and recipients |
| Backup compromise, failed restore or silent corruption | Critical | Encrypted backups; isolated credentials; immutable/offline copy where feasible; checksums; defined RPO/RTO; scheduled restore exercises | Backup integrity and restore alerts; isolate compromised backup path; restore to clean environment |
| Vendor or processor compromise | High | Data minimisation; processor due diligence; contractual security terms; subprocessor inventory; scoped credentials; encryption; exit/export plan | Vendor incident monitoring; suspend integration/credentials; assess affected data and notification duties |
| Family dispute, coercion or impersonation | High | Separate account identity from family relationship; no automatic lineage access; dispute hold; independent authority verification; confidential complaint route | Freeze disputed access/release; preserve evidence; human/legal review; do not disclose archive contents to resolve dispute |
| Legal demand or unauthorised disclosure request | High | Jurisdiction review; verified legal process; minimum-necessary disclosure; dual legal/security approval; documented decision | Legal hold and case log; challenge overbroad requests where appropriate; notify affected person unless prohibited |
| Data deletion or retention executed against wrong family | Critical | Tenant-scoped preview; confirmation and step-up; dual approval for bulk/destructive operations; backup/hold checks; deletion tombstones and audit | Alert on bulk deletion; pause jobs; restore where possible; verify affected tenants and scope |
| Denial of service or extortion | High | Rate limits; abuse controls; backup isolation; recovery runbooks; provider escalation; no dependence on public links | Availability monitoring; isolate abuse; restore service safely; communicate through verified channels |
| Environment/configuration error exposes preview or storage | Critical | Infrastructure-as-code review; private-by-default storage; deployment protection; secret scanning; environment separation; automated exposure tests | Continuous configuration checks; revoke public access/keys; preserve evidence; perform exposure assessment |
| Account closure or business failure strands archives | High | Contracted preservation term; member export; documented exit process; tested restore and migration; funded continuity plan | Trigger exit plan; communicate time-bound export; verify deletion and handover |

## 4. Mandatory security gates before any real family data

### Identity and account security
- Verified adult accounts only; MFA/passkeys supported.
- Recovery must not rely solely on family-admin approval or a weak email-only process.
- Session revocation must invalidate refresh tokens and active sessions within a documented window.
- Step-up authentication required for account recovery, permission changes, bulk exports and destructive actions.
- Rate-limit authentication, recovery, invitation and verification endpoints.

### Authorisation and tenant isolation
- Tenant context is resolved from the authenticated server-side membership, never trusted from request payloads.
- Every exposed table, object, search index, background job and export is tenant-scoped.
- Database and service-layer authorisation tests must agree.
- Family admins cannot read contributor-private content, bypass restrictions, alter contributor attribution or grant themselves broader rights.
- All negative tests must prove that a user cannot enumerate another tenant's records or confirm that an unknown resource exists.
- Deny by default when consent, authority or resource ownership is ambiguous.

### Media and secrets
- Private buckets only; no public object URLs.
- Validate file type by content, size, structure and safe processing path.
- Quarantine until malware scanning and processing checks pass.
- Encrypt in transit and at rest; document key ownership, rotation, access and recovery.
- Never expose service-role credentials or signing secrets to the browser.
- Redact credentials, invitation tokens, signed URLs and personal content from logs and telemetry.

### Operations and assurance
- Centralised security events with restricted access, integrity protection and retention schedule.
- Alerting for repeated denials, account recovery, privilege changes, bulk downloads, exports and break-glass access.
- Documented vulnerability reporting and patch timelines.
- Independent penetration test and privacy/security review before production release.
- Restore exercise, tenant-isolation test suite and incident tabletop completed before real data.
- A named security owner, privacy contact, incident commander and legal escalation contact must be appointed before pilot.

## 5. Incident severity and response

### Severity 1 — confirmed or highly credible sensitive-data exposure
Examples: cross-tenant access, stolen archive, exposed private bucket, compromised signing key, privileged insider abuse, unauthorised bulk export.

**Immediate actions**
1. Incident commander opens a restricted incident record and assigns an incident ID.
2. Contain the path: disable affected endpoint, revoke sessions/invitations/grants, suspend exports or isolate storage as appropriate.
3. Preserve evidence: access logs, request IDs, relevant configuration and forensic copies; do not destroy evidence during cleanup.
4. Protect other tenants: test whether the issue crosses family boundaries and disable shared vulnerable paths.
5. Engage security, privacy and legal leads; determine affected people, data categories, jurisdictions and processor involvement.
6. Make legally required regulator and individual notifications within applicable deadlines. Do not invent a universal deadline; obtain jurisdiction-specific legal advice.
7. Restore only from a verified clean state; rotate affected secrets and validate access controls.
8. Complete a post-incident review with root cause, scope, impact, corrective actions and accountable owners.

### Severity 2 — attempted compromise or contained single-account incident
Examples: repeated invitation abuse, suspicious login, blocked IDOR attempts, malware quarantined before access.

Contain the account or feature, preserve logs, assess whether access succeeded, reset credentials or revoke tokens as needed, and document closure criteria. Escalate to Severity 1 if confidentiality or integrity may have been lost.

### Severity 3 — operational or low-impact security weakness
Examples: non-sensitive configuration drift, non-exploitable dependency warning, isolated availability issue.

Log, assign an owner and remediation deadline, verify the fix and retain evidence. Escalate if exploitation or data impact is discovered.

## 6. Communication and family protection

- Use verified contact channels and neutral subject lines; do not reveal sensitive family details in notification previews.
- Tell affected people what happened, what information may be involved, what has been contained and what practical steps they can take.
- Do not speculate, minimise impact or claim that no data was accessed until evidence supports that conclusion.
- Do not disclose one family member's private content to another as part of incident communication.
- Provide a confidential route for questions, complaints, access restriction and support.
- Legal notification obligations and timing must be assessed for each relevant jurisdiction.

## 7. Evidence, privacy and retention

- Collect only evidence needed to investigate and meet legal obligations.
- Restrict incident records to named responders; keep family content out of general incident tickets.
- Record access to incident evidence.
- Apply legal holds only where authorised and scoped.
- Set and approve retention periods for security logs, forensic evidence and incident records before production.
- Delete temporary forensic copies and unnecessary personal data after the approved retention period, preserving only lawful required records.

## 8. Recovery and service continuity

- Maintain a documented service restoration order: identity and secrets, database integrity, private storage, authorisation, audit/monitoring, member access, then optional features.
- Never restore a compromised database or storage snapshot directly to production without validation.
- Re-run tenant-isolation, permission-precedence, export-scope and deletion tests after recovery.
- Verify backups by actual restoration, not merely successful backup-job status.
- Publish measured recovery objectives only after they are funded, technically supported and tested.
- Maintain a practical export and service-closure process; do not promise indefinite preservation.

## 9. Required tabletop exercises

Before pilot approval, conduct and document at least these scenarios using synthetic data:
1. A family admin attempts to open a contributor-private voice recording.
2. A valid invitation is forwarded to a different email address.
3. A member changes a family-space ID in an API request to target another tenant.
4. A support operator attempts to access a family archive without an approved ticket.
5. A short-lived media URL is copied and used after access revocation.
6. A bulk export is requested after a member's permission is withdrawn.
7. A backup restore reveals corrupted or cross-tenant records.
8. A family dispute challenges an administrator's authority.
9. A processor reports a breach involving stored media.
10. A service-closure event requires every family to export its archive.

Record the scenario, expected control, observed result, evidence, defect, owner, remediation date and retest result. Any critical failure blocks the pilot.

## 10. Residual risks and approval register

The following remain unresolved until the actual implementation and jurisdiction are known:
- Hosting provider, organisation ownership, data residency and processor/subprocessor terms.
- Key-management architecture and independent recovery authority.
- Identity proofing and account-recovery assurance appropriate to the risk.
- Specific security-log and incident-evidence retention periods.
- Legal notification rules across all relevant jurisdictions.
- Tested backup frequency, recovery point and recovery time objectives.
- Named incident commander, security owner, privacy lead and legal contact.
- Independent penetration-test scope and remediation sign-off.
- Funding for incident response, continuity, storage and archive export.

No risk is accepted by this design document. Each residual risk requires a named owner, written rationale, mitigation, review date and explicit approval before production.

## 11. Current status

This document is a security design artefact only. No incident-response service, monitoring pipeline, backup, restore process, penetration test, operational security team or family notification channel is represented as live. The static preview remains synthetic-data only. No database or production environment has been provisioned.