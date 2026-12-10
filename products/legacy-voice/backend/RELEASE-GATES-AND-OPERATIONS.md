# LEGACY VOICE — Release gates, operational controls and launch runbook

**Status: engineering specification only. Not an approval to launch or collect personal data.**

This runbook turns the security foundation and generational experience blueprint into release gates. It is deliberately fail-closed: a missing control blocks the affected capability.

## 1. Non-negotiable release boundaries

- Keep LEGACY VOICE in a dedicated project and isolated storage namespace. Never place its member records or media in IZAKHONO WebStart or another venture's shared production database.
- Do not collect real member stories, voice recordings, photographs, identity documents, family-tree information or guardian details in the static preview.
- Do not enable public registration, production recording, uploads, family invitations, scheduled delivery, AI features or posthumous release until the corresponding gates below are passed and independently verified.
- Do not describe a preview, branch, draft migration or staging environment as live or launched.
- No public media bucket, permanent media URL, client-side service-role secret, or client-supplied user ID as an authorization source.
- Fail closed when identity, consent, permission, provenance, guardian authority or release status cannot be established.

## 2. Environment and infrastructure gates

### Environment separation
- [ ] Dedicated LEGACY VOICE Supabase project exists in the approved organisation.
- [ ] Project region, plan, billing owner and monthly cost are recorded and approved.
- [ ] Development, staging and production credentials are separate.
- [ ] No production personal data is copied into development or preview.
- [ ] Secrets are held in the approved secret manager and are absent from source control, browser bundles, logs and support tickets.
- [ ] IZAKHONO-owned infrastructure has been assessed first; external hosting is documented as a reversible fallback.
- [ ] Backups, export destinations and recovery ownership are documented.

### Supabase project creation blocker
The dedicated project was not created because the KORA Production organisation reached its Free-plan active-project limit. No existing project was paused, deleted or upgraded. Resume only after the owner resolves the plan limit and approves any non-zero recurring charge. Re-check the organisation plan and project cost at that time; do not rely on an old quote.

## 3. Identity, authorization and privacy gates

- [ ] Authentication uses verified server-side tokens; the actor is derived from the verified identity.
- [ ] Every read, write, download, invitation, export and administrative action performs server-side authorization.
- [ ] Authorization checks resource ownership, family membership, item-level grants, contributor rights, consent state and member restrictions as applicable.
- [ ] Family administrators cannot override a contributor's private content or consent.
- [ ] Guardianship does not imply ownership, executor authority, beneficiary status or unrestricted access.
- [ ] Authorization is deny-by-default. Unknown, expired, disputed or revoked grants deny access.
- [ ] Service-role operations include explicit authorization checks because service-role access bypasses RLS.
- [ ] No direct browser access to the private data schema in v1. If the architecture later changes, every exposed table has reviewed RLS policies and explicit grants.
- [ ] Logs exclude raw story text, audio/video, signed URLs, secrets, identity documents and unnecessary personal data.
- [ ] Privacy notice, purpose limitation, lawful basis, retention, access/correction/deletion processes and cross-border processing have been reviewed for applicable jurisdictions, including South Africa's POPIA.

## 4. Media ingestion and preservation gates

- [ ] Upload authorization is checked before issuing a short-lived, single-purpose upload capability.
- [ ] Files enter quarantine; extension, MIME type, file signature, size and malware checks are performed server-side.
- [ ] Rejected or suspicious files cannot be served or processed.
- [ ] Original files are immutable after acceptance; edits and conversions create separately identified derivatives.
- [ ] Every asset records owner, uploader, subject where known, source, consent/permission, checksum, timestamps, processing status and retention state.
- [ ] Downloads use short-lived signed URLs issued only after authorization; URLs are never treated as permanent access grants.
- [ ] Storage encryption, key management, backup encryption and access logging are verified.
- [ ] Restore tests prove that originals and metadata can be recovered together.
- [ ] Export includes originals and a usable manifest; access to export is authenticated and time-limited.
- [ ] Deletion workflows cover primary storage, derivatives, search indexes, caches and backup expiry, with documented exceptions where law requires retention.

## 5. Consent and provenance gates

- [ ] Consent is recorded as a versioned event with purpose, scope, subject, capture method, timestamp and withdrawal path.
- [ ] Consent is granular: family sharing, transcription, translation, analytics, AI archive search, voice cloning, likeness generation and posthumous use are distinct purposes.
- [ ] No bundled or pre-ticked consent for AI, voice cloning, likeness generation or posthumous conversational use.
- [ ] Withdrawal stops future processing for that purpose and triggers a documented review of existing derivatives.
- [ ] The system distinguishes original recording, transcript, translation, edited recording, summary and AI-generated output in both UI and exports.
- [ ] Contributor rights and subject permissions are captured separately; family relationship alone is not permission.
- [ ] Disputed ownership, subject identity or consent blocks publication and sharing pending review.

## 6. Family and minor-safety gates

- [ ] Family relationships are labelled as family-provided and are not represented as legal proof of parentage, identity or inheritance.
- [ ] Relationship records can be corrected, disputed and annotated without silently erasing provenance.
- [ ] Invitations are single-use or otherwise replay-resistant, expire, and can be revoked.
- [ ] Child profiles are guardian-managed, age-appropriate and hidden from public discovery.
- [ ] No open direct messaging between minors and unknown adults.
- [ ] No child AI persona interaction by default.
- [ ] A safeguarding escalation route, abuse-reporting process and trained human review owner exist before child-facing access is enabled.
- [ ] Family-wide access never reveals a member's private collection by default.

## 7. Messages through time and continuity release gates

- [ ] Scheduled messages require a named recipient, intended milestone, time zone, delivery rule and member-approved content.
- [ ] The member can review, amend or cancel a scheduled message before dispatch.
- [ ] Delivery failures are visible to the account owner or authorised operator without exposing message contents unnecessarily.
- [ ] Inactivity, missed payments, account closure or a family member's assertion never constitutes proof of death.
- [ ] A death notification opens a restricted case; it does not release content.
- [ ] Death documentation authenticity and requester identity/authority are independently verified.
- [ ] Guardian, beneficiary, executor and Master's representative are distinct roles and are not inferred from family-tree membership.
- [ ] Disputes, conflicting instructions or uncertain authority pause release.
- [ ] Sensitive release requires documented human review and dual approval.
- [ ] The member's latest valid continuity instructions govern, subject to applicable law and the approved contract.
- [ ] The proposed objection period is not hard-coded until legal review approves the policy.
- [ ] After verified death, recurring collections stop in accordance with the valid mandate and contract. Family or estate payment requires a new valid agreement and mandate.

## 8. AI and digital-self gates

AI is disabled by default. No AI feature may impersonate a living or deceased person.

- [ ] Separate, specific consent exists for each source set, purpose, audience, duration and posthumous use.
- [ ] The system answers only from authorised, provenance-tracked archive material.
- [ ] Every answer identifies itself as AI-generated and exposes source references suitable for the member's permissions.
- [ ] Unsupported questions return an explicit “the archive does not contain this information” response.
- [ ] The model may not invent memories, beliefs, promises, advice, relationships, quotations or opinions.
- [ ] No voice or likeness cloning without separate, explicit, revocable permission and additional legal/safety review.
- [ ] Prompt-injection and malicious-content tests ensure archived text/media cannot override system policy or access controls.
- [ ] AI outputs are stored as derivatives, never as original testimony.
- [ ] Human review and a kill switch exist for harmful, misleading or privacy-violating outputs.

## 9. Operations, incident response and continuity

### Monitoring
- Alert on repeated authorization failures, unusual bulk reads/downloads, invitation abuse, failed uploads, suspicious admin access, export spikes and unexpected billing events.
- Keep tamper-evident audit events for access grants, consent changes, guardian changes, exports, deletion, admin actions and continuity-case decisions.
- Restrict audit access; audit logs themselves must not become a second archive of sensitive content.

### Incident response
1. Triage and contain the affected account, token, endpoint or media object.
2. Preserve relevant security evidence without copying unnecessary personal content.
3. Revoke compromised sessions, keys, invitations and signed URLs where applicable.
4. Assess affected data subjects, jurisdictions, legal duties and contractual notification timelines.
5. Notify the designated privacy/security lead and obtain legal guidance where required.
6. Communicate with affected members through an approved channel and document decisions.
7. Recover from known-good backups, rotate secrets and validate permissions before restoring service.
8. Complete a post-incident review with corrective actions and owners.

### Recovery
- [ ] Recovery point and recovery time objectives are approved before paid onboarding.
- [ ] Backup frequency and retention match the actual service promise.
- [ ] Restore drills include database, object storage, encryption keys/configuration, consent history and audit continuity.
- [ ] A documented succession owner can operate the service if the original operator becomes unavailable.
- [ ] No “permanent”, “forever” or 100-year preservation claim until funding, custody, storage migration and succession are contractually and technically supported.

## 10. Pre-launch acceptance suite

The release candidate must pass automated tests and a human review for each item:

1. Member A cannot read, edit, enumerate or download Member B's private story by changing an ID.
2. A family contributor cannot access another contributor's private collection.
3. Revoked, expired and disputed grants immediately deny new access.
4. A signed media URL expires and cannot be used to obtain a different asset.
5. A file in quarantine cannot be previewed, downloaded, transcribed or passed to AI.
6. A transcript or AI derivative never appears as the original recording.
7. A member can withdraw a purpose-specific consent and the processing pipeline respects it.
8. A family relationship does not grant legal or archive access.
9. A minor cannot be contacted through an unapproved adult-to-child messaging path.
10. A death notification without verified evidence cannot release any content.
11. Conflicting guardian claims pause release and create an auditable review case.
12. AI refuses unsupported questions and cannot retrieve sources outside the caller's grants.
13. Export contains only the requesting member's authorised originals and metadata.
14. Deletion and backup-expiry behaviour matches the published retention policy.
15. A full restore drill recovers database and media with permissions intact.
16. Cancellation does not silently delete the archive or trap the member's originals.
17. Billing stops or transitions only according to the valid mandate, contract and verified continuity case.

## 11. Release decision record

A release decision must identify:
- release version and commit;
- environment and project reference;
- security/privacy reviewer and date;
- legal review scope and unresolved issues;
- test report and restore-drill evidence;
- approved features and explicitly disabled features;
- data controller/operator roles and support escalation owner;
- billing, cancellation and export terms;
- rollback owner and rollback trigger.

**No launch decision is implied by completion of this document.** The product remains a preview until the dedicated infrastructure, implementation, testing, legal review and release approval are complete.
