# LEGACY VOICE — Adult Pilot Privacy Data Inventory and Retention Decision Register

**Classification:** INTERNAL — CONFIDENTIAL — PRIVACY / ENGINEERING DESIGN  
**Status:** Decision framework only. Not a completed DPIA, legal opinion, retention schedule or deployed control.  
**Scope:** Invitation-only adult-family pilot using synthetic data until approval.

## 1. Purpose and limits

This register identifies the categories of information the proposed adult pilot may process, why each category is needed, who may access it, and which retention decisions must be made before real family data is accepted.

It does not establish a universal retention period. Retention must be determined by purpose, applicable law, signed family agreement, member instructions, rights of contributors and subjects, security needs and the verified ability to export or delete data.

## 2. Data inventory

| Data category | Examples | Purpose | Default access boundary | Decision before pilot |
|---|---|---|---|---|
| Account identity | Verified email, authentication subject, account status | Authenticate invited adults and recover accounts | Identity service; minimum app linkage | Identity provider, MFA, recovery and account deletion |
| Invitation metadata | Normalised email, inviter, role, token hash, expiry, acceptance | Invite a named adult safely | Inviter/admin within family scope; token never exposed after issue | Delivery vendor, expiry and abuse controls |
| Family membership | Family ID, role, status, join/revocation timestamps | Enforce family membership and permissions | Member sees own membership; admins see authorised roster fields | Role boundaries and dispute process |
| Family people and relationships | Display name, relationship label, optional context | Organise family history | Only expressly shared family information | Avoid collecting sensitive relationship details without need |
| Heritage content | Written stories, letters, traditions, knowledge | Preserve member-contributed heritage | Creator-private unless explicitly shared | Content ownership, third-party rights, export and deletion |
| Media metadata | File name, type, size, checksum, storage key | Secure media handling and integrity | Creator and authorised processing services | Metadata minimisation and filename sanitisation |
| Original media | Audio, video, photographs, documents | Preserve selected family material | Creator-private unless expressly shared | Encryption, scanning, retention, backup and restoration |
| Derivatives | Transcript, translation, edit, caption | Accessibility and editorial services | Same or narrower permissions than source | Separate provenance and consent for each processing purpose |
| Consent evidence | Purpose, scope, text version, timestamp, withdrawal | Demonstrate and enforce permission | Subject/member and tightly authorised compliance staff | Evidence integrity, access and retention basis |
| Security/audit events | Actor, action, resource ID, time, outcome | Investigate access and security incidents | Restricted security operators; no content body | Log minimisation, integrity and retention period |
| Support case metadata | Ticket, issue type, approved access grant | Resolve member support requests | Assigned support staff; no archive content by default | Ticket vendor, access expiry and deletion |
| Export records | Requester, scope, job state, expiry | Give members a usable export | Requester and narrowly authorised operators | Export packaging, expiry, delivery and cleanup |
| Billing metadata (future only) | Agreement reference, invoice, mandate status, payment event | Administer a separately approved private service | Finance role; never archive content | Provider, legal basis, retention and reconciliation |
| Analytics (minimal) | Reliability and feature events | Improve service quality and security | Aggregated/de-identified where possible | No behavioural advertising; disable nonessential trackers |

## 3. Sensitive-data minimisation

The initial pilot must not request or infer:
- national identity numbers, passport numbers or biometric identifiers;
- medical, financial, political, religious, sexual or other special-category details unless a future, specifically justified feature is approved;
- precise location histories or continuous device location;
- contact lists, address books or social graphs;
- children's personal details or child account credentials;
- death certificates or estate documents;
- voiceprints or biometric templates;
- raw payment credentials or bank account credentials.

Members may voluntarily include sensitive information in a story or document. The product must explain that contributors are responsible for having rights to share material about other people, provide a private-by-default choice, and offer restriction, correction and deletion routes subject to lawful retention obligations. The pilot should not encourage upload of identity or estate documents.

## 4. Retention and deletion decision register

No duration is pre-approved by this document. Before pilot launch, the owner and qualified counsel must approve a documented period or event-based rule for each category.

| Record class | Retention trigger to define | Required exit behaviour |
|---|---|---|
| Unaccepted invitations | Expiry, revocation or delivery failure | Invalidate token; delete or minimise stale invitation metadata |
| Authentication/security events | Event date and incident/legal hold status | Expire under approved schedule; preserve only documented incident evidence |
| Active family membership | Membership end, account closure or family closure | Revoke access immediately; retain minimal evidence where required |
| Heritage records and originals | Member deletion request, contract end, family closure, legal hold | Export where requested; delete from active systems and schedule backup expiry |
| Derivatives | Source deletion, consent withdrawal or purpose end | Delete or regenerate only if lawful and authorised; preserve provenance where needed |
| Consent evidence | Consent withdrawal, purpose end, legal limitation period | Retain minimum proof required to demonstrate historical choice or legal compliance |
| Audit events | Event date, security investigation or legal hold | Tamper-resistant retention followed by controlled expiry |
| Support cases | Ticket closure and applicable limitation period | Remove unnecessary content and attachments; retain minimum case evidence |
| Export packages | Successful delivery or short expiry | Expire links and delete temporary package and staging files |
| Backups | Backup rotation and restore testing cycle | Ensure deleted content ages out according to a documented backup lifecycle |
| Billing records (future) | Invoice/transaction date and statutory requirements | Retain only the records required for accounting, tax, mandate and dispute obligations |

### Mandatory deletion design

- Separate deletion from immediate access revocation: access must be revoked promptly while deletion proceeds through controlled jobs.
- Record the requester, scope, legal basis, decision, completion status and exceptions without copying deleted content into the audit log.
- Propagate deletion to active database rows, object storage, derivatives, search indexes, caches, exports and subprocessors where applicable.
- Define how backup copies expire; never promise immediate erasure from immutable backups unless technically verified.
- If retention is legally required, restrict the retained record, document the reason and prevent ordinary product use.
- Verify deletion by resource identifiers and storage checksums/metadata without unnecessarily reopening content.
- Provide the member a clear completion notice and explain any legally required retained categories.

## 5. Access and disclosure controls

- Do not use family membership as blanket consent to read another person's content.
- Do not disclose archive contents to sponsors, employers, insurers, partners or family administrators merely because they fund or administer an engagement.
- Do not use content for advertising, profiling, data brokerage or general model training.
- Support access to content is off by default. A time-limited grant must identify a ticket, operator, approver, purpose, scope and expiry.
- Legal requests must be verified, scoped, documented and reviewed by qualified counsel before disclosure unless an applicable emergency exception is confirmed.
- A family dispute must not be resolved by silently transferring ownership or widening access.

## 6. Data protection impact assessment — required questions

Before a real pilot, complete a formal assessment that answers and records:
1. Who is the responsible contracting entity and who determines processing purposes?
2. Which parties are controllers, operators/processors and subprocessors?
3. What lawful basis applies to each processing purpose and each person's data?
4. How are third-party subjects, identifiable people in photographs and storytellers' rights handled?
5. What is the impact of family disputes, estrangement, adoption, blended families and contested relationships?
6. How can members exercise access, correction, objection, restriction, export and deletion rights?
7. What happens when a member withdraws consent after material has been shared or professionally edited?
8. Which countries store or access identity, content, backups, support tickets and telemetry?
9. What transfer safeguards and local notices are required for each jurisdiction?
10. What is the breach response, notification decision process and evidence-preservation procedure?
11. How are authentication compromise, coercion, insider access and account recovery abuse addressed?
12. How are long-term preservation costs funded without making unsupported “forever” promises?
13. What happens if a vendor, platform or the service itself closes?
14. Which residual risks are accepted, by whom, and with what review date?

## 7. Pilot data rules

- Use synthetic people, stories, emails and media in development, staging and acceptance testing.
- Do not invite a real family until the dedicated backend is approved, identity and tenant controls are tested, privacy/legal review is signed off and the family agreement is executed.
- Do not upload real family content to the static preview, public issue trackers, analytics tools or AI systems.
- Do not enable child accounts, AI conversations, voice/likeness generation, scheduled future delivery, death verification or posthumous release in the initial pilot.
- Keep payment and billing data outside the heritage content store. Billing is a future, separately approved integration.
- Maintain a subprocessor register and vendor exit/export plan.

## 8. Approval record required before real data

The release file must contain:
- approved data inventory and retention schedule;
- completed privacy impact assessment and legal review;
- approved data-processing and family service agreements;
- approved subprocessor and international transfer register;
- verified authentication, tenant isolation and RLS test results;
- tested export, deletion, backup restoration and incident response;
- security review and documented residual-risk acceptance;
- explicit owner approval for the dedicated environment and pilot cohort.

**Release rule:** No real family information is collected until every applicable approval and technical test above is documented. This register is not proof that those controls exist.
