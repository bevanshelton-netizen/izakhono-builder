# LEGACY VOICE — Private Family Platform Architecture & Security Design

**Classification:** INTERNAL — CONFIDENTIAL — ENGINEERING DESIGN  
**Status:** Proposed architecture only. Not deployed, not a migration, not a certification.  
**Scope:** Invitation-only adult-family pilot foundation.  
**Owner rule:** Check IZAKHONO-owned infrastructure first. Do not provision external infrastructure or create a database without explicit owner approval.

## 1. Architecture decision

LEGACY VOICE is a multi-tenant, privacy-first family heritage service. Each family receives a logically isolated private environment. Identity, family membership, content rights, consent and access grants are separate concepts.

The browser is an untrusted client. Every sensitive operation is authorised server-side and enforced again at the database and private object-storage boundaries.

### Logical components
1. Private responsive member application; no public profiles, directory, archive or self-service registration.
2. Identity/session service: verified adult accounts, MFA/passkeys, recovery, session revocation and step-up authentication.
3. Invitation service: expiring, single-use invitations with hashed token storage and verified acceptance.
4. Family and permission service: tenant membership, contributor rights, collection/item grants, guardian scope and access evaluation.
5. Heritage service: stories, people, relationships, timeline, traditions and contextual metadata.
6. Private media service: private object storage, resumable uploads, file validation, malware checks, checksums and short-lived authorised reads.
7. Consent and continuity service: purpose-specific consent, member instructions, guardian nominations and restricted posthumous workflow.
8. Audit and monitoring service: append-only access/security events, alerts and privileged-access review.
9. Export and retention service: portable archive packages, deletion workflows, retention timers and restore verification.
10. Optional AI service: disabled in the initial pilot; separately isolated and gated by purpose-specific consent and safety review.
11. Billing boundary: I-Pay may later manage agreements and collection. Billing status alone never grants access to private contributions.

This is a logical architecture, not a decision to use a particular cloud provider. Hosting and database selection follow the IZAKHONO-owned infrastructure assessment.

## 2. Initial adult-family pilot scope

### Included
- Verified adult sign-in and account recovery.
- Invitation-only family-space membership.
- Adult member, family administrator and tightly limited support roles.
- Family branches, person records, stories, photographs and audio uploads.
- Contributor attribution and item/collection permissions.
- Private media playback and download after authorisation.
- Consent history, access-change audit and family export.
- Account/session revocation, invitation revocation and member removal.
- Backup, restore and deletion tests.

### Excluded until separately approved
- Child logins or direct child accounts.
- Open messaging or contact with unknown people.
- Posthumous release of private content.
- Synthetic voice, likeness or AI persona.
- AI chat over family archives.
- Public family trees, profiles, archives or search.
- Public signup, pricing, checkout or marketing funnel.
- Automatic sharing based only on family relationship.
- Automatic permission expansion by family administrators.
- Use of family content for advertising or general model training.

## 3. Identity, membership and authority

Keep these concepts separate:
- Account: a verified human login identity.
- Family person: a person represented in a family tree; they may not have an account.
- Family membership: an explicit, revocable relationship between an account and one family space.
- Contribution rights: who created, supplied, photographed, edited or is depicted in an item.
- Family administrator: manages invitations and permitted family settings; does not own other people's content.
- Guardian: separately verified, time- and scope-limited authority for a defined descendant or continuity task; not automatically an executor or content owner.
- Support operator: no standing content access. Exceptional access must be ticketed, approved, time-limited, purpose-limited and audited.

One person may belong to multiple family spaces only through separate invitations and grants. A login or family relationship never creates cross-family access.

## 4. Tenant isolation

Every tenant-owned record carries a non-null, immutable family-space identifier generated server-side. The identifier supplied by a browser is never proof of authority.

Required controls:
- Database policies enforce tenant membership and resource-level permission.
- Server-side checks evaluate the same policy before every sensitive operation.
- Private storage object keys include a tenant namespace, but obscurity is not access control.
- Storage is private; public buckets and permanent public URLs are prohibited.
- Background jobs carry explicit tenant context and re-check current authorisation at execution time.
- Search indexes, caches, exports, logs and analytics are tenant-scoped and tested for leakage.
- Support tooling cannot search or browse family content by default.
- Cross-tenant requests fail closed and do not reveal whether another family or object exists.
- No cross-family search, recommendation or shared family directory.

A family administrator cannot change a record's tenant, claim another member's contribution, grant themselves access to private material or expand another contributor's permissions.

## 5. Proposed logical data model

These are conceptual entities, not SQL migrations. Final schema and indexes require threat modelling and provider review.

**Identity and tenancy**
- Accounts: internal account ID, verified identity references, status and security timestamps.
- Member profiles: display name, locale, accessibility preferences and minimal profile fields.
- Family spaces: tenant ID, family display label, lifecycle status and contract reference.
- Family memberships: account, tenant, membership state, role and accepted invitation.
- Family invitations: tenant, inviter, intended recipient, hashed one-time token, intended role, expiry, acceptance and revocation state.

**Heritage content**
- Family people: represented person, display name, privacy state and optional account link.
- Family relationships: relationship label, source, verification state and visibility.
- Family branches: tenant-scoped family grouping.
- Stories: tenant, storyteller, title, narrative, language, time context, status and sensitivity label.
- Media assets: tenant, private object key, original/derivative classification, MIME type, size, checksum, encryption metadata, upload status and retention state.
- Story context links: links to people, places, events, branches and traditions.
- Contributions: contributor, uploader, photographer, editor, depicted person and rights references.

**Rights and governance**
- Consent events: subject, asset/scope, purpose, consent text/version, affirmative action, timestamp, source, withdrawal and legal basis reference.
- Access grants: grantee, resource scope, allowed actions, purpose, start, expiry, revocation and grantor.
- Guardian nominations: nominator, nominee, role scope, verification state, start/expiry and revocation.
- Continuity instructions: member-authenticated, versioned instructions and sealed release rules.
- Audit events: actor, tenant, action, resource reference, decision, timestamp, request ID and minimal security metadata.
- Export jobs: requester, scope, authorisation decision, status, expiry and delivery event.
- Deletion requests: requester, target scope, legal hold and completion evidence.
- Retention policies: contract, asset class, preservation term and expiry handling.

Sensitive identity/death evidence must not be stored in general media storage. If a future legal workflow requires evidence, store the minimum necessary in a separately restricted evidence vault with retention limits and audited access.

## 6. Authorisation and permission precedence

Use deny-by-default, resource-level authorisation. A valid login is necessary but never sufficient.

For every request verify:
1. Account active and session valid.
2. Active membership in this exact family space.
3. Resource belongs to that family space.
4. Requested action is explicitly allowed.
5. Grant covers this exact item/collection/branch and time.
6. Contributor consent is valid for this purpose and audience.
7. No stricter restriction, withdrawal, legal hold or revocation applies.
8. Step-up authentication is satisfied where required.
9. Decision is logged.

Apply the most restrictive applicable rule:
1. Legal restriction, safety hold or valid deletion/withdrawal restriction.
2. Contributor/rights-holder restriction for their contribution or identifiable material.
3. Member's explicit item-level instruction.
4. Collection-level grant.
5. Family-branch or descendant grant.
6. Family-level default.
7. No grant means deny.

A broader family-level grant cannot override a stricter item-level restriction. Administrators can manage invitations and family structure but cannot bypass this precedence. Contributor-private material remains private from the family administrator unless the contributor grants access or a lawful, reviewed exception applies.

Keep actions distinct: discover metadata, view, play, download original, download derivative, contribute, edit own, manage collection, invite member, manage family settings, request export and approve continuity action. Do not collapse these into one generic member permission.

## 7. Invitation protocol

1. An authorised family administrator enters the recipient's email and selects a permitted role.
2. Server verifies inviter authority and role ceiling.
3. Server generates a cryptographically random, single-use token and stores only its secure hash.
4. Invitation is bound to intended email, tenant, role and expiry. No family data or access scopes in the URL.
5. Deliver a neutral message that does not reveal sensitive family details.
6. Recipient verifies the intended email and completes adult identity/account verification.
7. Server checks token hash, expiry, revocation, email and unused state; atomically consumes it.
8. Membership activates with only the named role and minimum grants.
9. Recipient sees a plain-language explanation of their access.
10. Log invitation creation, delivery outcome, acceptance, expiry, rejection and revocation.

Tokens must not be logged, exposed in analytics/referrer headers, reused or accepted by a different email. Rate-limit creation and acceptance. Resend by revoking the old token and issuing a new one.

## 8. Private media ingest and delivery

**Upload:** member requests upload intent for a specific collection; server checks membership, contribution permission, quota and file constraints; server creates a pending asset and short-lived upload capability; client uploads to private storage; finalisation verifies tenant, MIME/type, size, checksum and completion; scan/quarantine; preserve original; create derivatives as separate linked records; make asset available only after checks and current authorisation pass.

**Read/play/download:** client requests a specific action on an asset; server re-evaluates membership, grant, consent, expiry and restrictions; server issues a short-lived signed URL or streams through an authorised service; log a minimal access event. Revocation blocks new access; the maximum signed-URL lifetime bounds already-issued access.

Signed URLs are bearer credentials. Keep expiry short, never publish them, never store them in analytics and never treat a hard-to-guess URL as permission control.

## 9. Database and storage security requirements

If Supabase is selected after owner approval:
- Use a dedicated LEGACY VOICE project; never the shared IZAKHONO WebStart project.
- Keep service secrets server-side; never expose service-role or secret keys in browser code or public environment variables.
- Enable row-level security on every exposed table and use restrictive policies that include tenant and resource authorisation.
- An authenticated database role alone is not an authorisation rule.
- Do not use user-editable profile metadata for privilege decisions.
- Avoid views that bypass row policies; use invoker security where supported or keep views inaccessible to client roles.
- Do not create broadly executable privileged functions. Any unavoidable privileged operation needs a narrow interface, explicit identity checks, fixed search path, limited grants and security review.
- Private Storage buckets only; object policies must validate the corresponding tenant asset and permission.
- Separate migration, staging and production credentials; pin dependencies and retain lockfiles.
- Run provider security advisors and direct API/RLS tests before real data.

No database project, schema, bucket, auth provider or migration is created by this design.

## 10. Recovery, revocation and family disputes

- Provide passkey/MFA support and verified recovery channels.
- High-risk recovery requires step-up checks and notifications to existing verified channels.
- Revoke sessions and refresh credentials when accounts are disabled, recovered or compromised; do not rely solely on deleting a user.
- Membership revocation blocks new requests and invalidates active sessions/tokens within a defined tested interval.
- Invitation revocation prevents acceptance immediately.
- Family disputes trigger a temporary hold on contested items, not automatic release to an administrator.
- Contributor departure does not silently transfer private material to another member.
- Maintain human-reviewed escalation with documented authority and evidence minimisation.

## 11. Audit and staff access

Audit sign-in/MFA/recovery, invitation lifecycle, membership/role changes, permission/consent changes, media upload/view/play/download/deletion, exports, guardian/continuity changes, privileged support access, policy overrides and suspicious cross-tenant attempts.

Audit records should be append-only to application roles, time-synchronised, tamper-evident and retained under a documented schedule. Never log story content, passwords, tokens or signed URLs.

Exceptional staff access requires a ticket, reason, approval, limited duration/scope, member notification where safe and lawful, and post-access review. No routine support browsing.

## 12. Export, retention, deletion and preservation

- Export includes permitted originals, useful derivatives, metadata, provenance and a readable manifest.
- Export is tenant-scoped and includes only items the requester may export.
- High-risk exports require step-up authentication and audit.
- Export links expire and are not permanent public URLs.
- Deletion checks legal hold and contract requirements, removes active copies, schedules backup expiry under the declared backup policy and records completion.
- Explain that encrypted backups may retain deleted data until their documented rotation expiry; do not promise instantaneous deletion from every backup.
- Cancellation/non-payment follows clear notice, grace, export and retention rules. Do not use access to private memories as coercive debt collection.
- Continuing preservation after the contracting member's death requires a new agreement and valid payment mandate.

## 13. Reliability and preservation objectives

Before a paid pilot, define measurable availability, maintenance, upload retry, recovery point objective, recovery time objective, backup frequency, encryption, geographic placement, restore-test frequency, retention, service-closure export and incident-response targets from actual infrastructure capability.

Do not promise 24/7 support, multi-region residency, immutable backups, a century of storage or numeric RPO/RTO until the chosen infrastructure demonstrates it.

## 14. Threat model — minimum tests

| Threat | Required mitigation / test |
|---|---|
| Member changes family ID in a request | Server and database deny cross-tenant read/write |
| User guesses another asset ID | No metadata/existence leakage; media read denied |
| Administrator attempts to access private contribution | Contributor restriction wins; deny and log |
| Invitation token is forwarded | Email binding and identity verification prevent wrong-recipient acceptance |
| Expired/revoked invitation reused | Atomic single-use state rejects it |
| Signed media URL is copied | Short expiry; no permanent/public URL; revoke new grants |
| Browser edits role/tenant claims | Server ignores client role claims; authoritative membership lookup |
| User changes profile metadata to become admin | Privilege comes only from trusted server-side records |
| Export job ID is guessed | Download re-authorises requester and tenant |
| Background job runs after revocation | Worker re-checks live grants before processing/delivery |
| Support agent browses family archive | No standing access; approved break-glass flow |
| Backup restore exposes data | Restore in isolation; validate controls before reconnecting |
| Search/cache leaks another family | Tenant-scoped keys and adversarial isolation tests |
| Family dispute triggers premature release | Freeze contested scope; human/legal review |

## 15. Verification gates before real family data

**Gate A — Ownership and architecture**
- [ ] IZAKHONO-owned infrastructure inventory completed.
- [ ] Source-of-truth repository and backup ownership confirmed.
- [ ] Hosting, data-residency and processor/subprocessor choices approved.
- [ ] Dedicated LEGACY VOICE environment approved by owner.
- [ ] Threat model and privacy impact assessment reviewed.

**Gate B — Core security**
- [ ] Identity, MFA, recovery and session revocation tested.
- [ ] Invitation binding, expiry, single use and revocation tested.
- [ ] Cross-family isolation tested via UI, direct API, database and storage.
- [ ] Contributor-private rules tested against administrator actions.
- [ ] Permission precedence and consent withdrawal tested.
- [ ] Signed media access and revocation tested.
- [ ] Export, deletion and backup restore tested.
- [ ] Audit integrity and staff-access process tested.
- [ ] Independent penetration test completed; critical/high findings remediated.

**Gate C — Adult-family pilot**
- [ ] Signed family-specific agreement and named family authority.
- [ ] Adult-only participants in initial pilot.
- [ ] Real family content introduced only after prior gates pass.
- [ ] Support, incident response, family dispute and service-closure process rehearsed.
- [ ] Measured storage and support costs documented.

## 16. Current infrastructure and approval status — 8 December 2026

- Development remains in bevanshelton-netizen/izakhono-builder, branch feature/legacy-voice-member-studio-preview.
- Member studio remains a static prototype with synthetic sample data only.
- Vercel deployment-level SSO is enabled; this is an owner/developer gate, not family-member authentication.
- SentinelX reports no connected hosts. One enrolled host, LAPTOP-EM9PHP6R, is offline. No live NODE01 runtime was available to inspect during this check. Do not assume the laptop is NODE01 or a production host.
- No saved SentinelX infrastructure integrations were present in the current inspection.
- No dedicated LEGACY VOICE database project has been approved or created.
- Do not use the shared IZAKHONO WebStart Supabase project.
- No database schema, storage bucket, auth service, family invitation or payment integration has been deployed.
- No real family onboarding or live preservation service is authorised.

Owner approval is required before provisioning the dedicated database/backend environment or making a paid hosting/storage commitment. Documentation, threat modelling and code review may proceed without creating infrastructure.

## 17. Definition of done

The private adult-family pilot is ready only when an invited adult can securely join the correct family space, contribute an original story, choose precise access, see who has permission, revoke access, retrieve an authorised export and trust that another family, an administrator or an unauthorised employee cannot see private material. These behaviours must be independently tested and evidenced—not inferred from a polished interface.
