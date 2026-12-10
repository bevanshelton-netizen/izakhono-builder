# LEGACY VOICE — Ownership, Governance & Infrastructure Separation

**Status:** Architecture directive  
**Applies to:** LEGACY VOICE product, platform, members, family archives, contractors and service providers  
**Principle:** LEGACY VOICE is an independent product and operating environment. It is not a KORA product, division, customer, subsidiary or managed service.

## 1. Separation directive

KORA and LEGACY VOICE must be treated as unrelated operating businesses for product, technical, commercial and data-governance purposes. The fact that an account, organisation, repository, developer or service provider is available does not create ownership, authority, partnership or permission to use it.

No KORA system, account, database, storage bucket, credentials, billing profile, customer list, contractor access or operational process may be used for LEGACY VOICE unless a separate, explicit, documented agreement is approved by the authorised parties. No such arrangement is assumed by this directive.

## 2. LEGACY VOICE control boundary

LEGACY VOICE must have separately identifiable and controlled:

- Product ownership and decision-making authority, with legal ownership and signatory details recorded only after documentary verification.
- Product roadmap, brand assets, domains, repositories and release approvals.
- Cloud organisation, project, database, object storage, encryption keys, secrets and backups.
- Identity provider, administrator roles, member authentication and family permissions.
- Billing account, payment-provider configuration, invoices, subscriptions and financial reporting.
- Privacy notices, consent records, data-subject requests, retention schedules and incident response.
- Supplier, contractor, processor and partner agreements, with least-privilege access and defined purposes.

This document does not itself establish legal ownership, transfer intellectual property, appoint a data controller or processor, or authorise spending.

## 3. Infrastructure decision order

1. Inventory IZAKHONO-controlled infrastructure and verify actual ownership, administrative control, capacity, security posture, cost and contractual suitability.
2. Use an IZAKHONO-owned environment only if it can provide a dedicated LEGACY VOICE boundary, separate credentials, separate billing attribution, access isolation, backups and auditable administration.
3. If suitable owned infrastructure is unavailable, select a dedicated external LEGACY VOICE organisation/account. The account must be controlled for LEGACY VOICE and must not be nested under or administered through KORA.
4. Preserve portability: documented exports, infrastructure-as-code where practical, independent domain control, tested backups and reversible provider dependencies.

“Owned-first” is an infrastructure preference, not permission to mix tenants or expose another business's data.

## 4. Data isolation — mandatory

- No LEGACY VOICE personal data, family archives, recordings, photographs, transcripts, identity documents, consent records or member metadata may be stored in KORA databases or storage.
- No shared database schemas, service-role keys, admin credentials, API tokens or unrestricted cross-project access.
- No cross-business analytics, mailing lists, support access or customer-data reuse.
- Any processor must be named, contracted, purpose-limited and granted only the minimum access needed.
- Test environments use synthetic data. Real family content must not be used for development, demos or testing without explicit, specific permission and safeguards.
- Data export, deletion, retention and backup restoration must be documented and tested.

## 5. Governance and access

- Maintain separate named administrators and role-based access.
- Require MFA for privileged accounts and use individual accounts rather than shared logins.
- Record access grants, changes, revocations and security incidents.
- KORA personnel have no default access to LEGACY VOICE systems or content.
- Family relationships do not automatically confer access to a member's archive.
- Member consent and continuity instructions must be explicit, versioned and revocable where applicable.
- AI use, voice likeness, digital-self representation and posthumous access remain opt-in and subject to separate safeguards.

## 6. Commercial and financial separation

LEGACY VOICE must have its own pricing, customer terms, revenue reporting, payment-provider configuration, refunds, subscriptions and cost attribution. KORA must not collect, invoice, administer or receive LEGACY VOICE revenue by default. Any future inter-business service arrangement requires a written agreement, clear scope, pricing, data-processing terms and approval by authorised representatives.

No paid cloud upgrade, project creation, migration, domain purchase or other charge is authorised by this document.

## 7. Current known constraints and release status

- The public concept website and member-studio preview are prototypes, not an operational member service.
- The member-studio development branch and draft pull request remain subject to review; this directive does not authorise merge or production release.
- The previously considered Supabase organisation belongs to KORA Production and is excluded from LEGACY VOICE provisioning.
- No LEGACY VOICE production database, member accounts, recording pipeline or family archive is authorised until a dedicated environment and required security, privacy, legal and operational gates are verified.
- Existing previews and unrelated business projects must not be deleted, paused, repurposed or overwritten as a shortcut.

## 8. Approval gates before live data

Before onboarding members or accepting personal/family content, verify:

1. Legal entity, ownership, controller/processor roles and authorised signatories.
2. Dedicated infrastructure organisation/account and documented administrator control.
3. Tenant isolation, authentication, authorisation, encryption, key management and audit logging.
4. Privacy impact assessment, notices, consent, retention, export and deletion procedures.
5. Backup, restore, incident response, support and continuity operations.
6. Independent security testing and remediation of critical/high findings.
7. Production acceptance, monitoring, billing transparency and rollback plan.

Until these gates are evidenced, status remains **PREVIEW ONLY — NOT APPROVED FOR LIVE MEMBER DATA**.

## 9. Change control

Any proposal to share infrastructure, data, personnel, billing or operational control with KORA must be treated as a new exception request. It requires a written business reason, data-flow and risk assessment, contractual terms, explicit approval and a documented exit plan. Silence, convenience, prior account access or technical availability are not approval.
