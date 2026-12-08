# LEGACY VOICE — Secure foundation / engineering gate

## Infrastructure decision
- IZAKHONO-owned infrastructure was checked first.
- The connected IZAKHONO WebStart Supabase project is ACTIVE_HEALTHY, but it is a shared control-plane with unrelated product schemas and existing warnings. **Do not add LEGACY VOICE member data or tables to it.**
- No dedicated LEGACY VOICE database project currently exists.
- The connected Supabase organization has one listed organization. A dedicated new project quote returned **$0/month**. Project creation still requires the owner's explicit selection/confirmation of that organization.
- The owner laptop is connected to SentinelX, but it is not treated as the NODE01 product runtime. No LEGACY VOICE server deployment was performed.
- Vercel remains an external preview fallback. Its API deployment quota currently blocks a fresh deployment; no claim of a new live release is made.

## Proposed separation
Create a dedicated LEGACY VOICE Supabase project, separate from IZAKHONO WebStart, FAISReady, Edu-Build and KORA production databases. Keep each venture's operational and financial identity separate.

## Data model draft
See `SCHEMA-DRAFT.sql`. It is a design artefact only and has not been applied to any database.

The model covers:
- member profile tied to Supabase Auth identity;
- append-oriented consent events with version, purpose, scope and withdrawal;
- stories and source provenance;
- private media metadata;
- family invitations and granular access grants;
- family groups, family people profiles, flexible family-defined relationship labels, contributor-to-story links and family timeline events;
- scheduled milestone messages;
- guardianship instructions and verification state;
- AI conversations and response provenance;
- audit events.

### Multi-generational data safeguards

The schema draft now includes family groups, family people profiles, family group membership, flexible relationship records, family timeline events and links between stories and people. These are family-history records, not legal proof of parentage, identity, inheritance or beneficiary status.

Before implementing these tables, enforce the following in server-side authorization and validation:
- Verify that both people in a relationship belong to the same family group, and that the actor may edit that group.
- Verify that a story, person, timeline event and family group belong to the same authorised family context before linking or sharing them.
- Do not let a family-group administrator override a contributor's private-story or media permissions.
- Treat child profiles as guardian-managed records; do not create direct child accounts, open messaging or AI conversations until a separate child-safety, age-assurance and privacy review is approved.
- Keep relationship labels family-defined and visibly distinguish unverified, member-confirmed and disputed relationships.
- Do not infer legal next-of-kin, estate beneficiary, executor or inheritance rights from family-tree relationships.

## Mandatory security boundaries
1. No public storage bucket. The proposed `legacy-voice-private` bucket is private.
2. No browser access to the private data schema in v1. The schema is not exposed through the Data API; all application actions go through authenticated server-side endpoints.
3. Verify the user's access token server-side on every request. Derive the actor identity from the verified token, never from a client-supplied user ID.
4. Never expose Supabase service-role/secret keys to browser code, mobile apps, logs or source control.
5. Server-side service-role access must still apply explicit owner, family-grant, consent and guardian checks on every operation; service-role bypasses RLS.
6. Short-lived signed media URLs only after authorization. No permanent public URLs.
7. Separate original recordings, human-approved transcripts, edited derivatives and AI-generated outputs.
8. AI responses must cite internal source IDs, label themselves as AI, and return an explicit insufficient-source result when the archive does not support an answer. No invented quotations or impersonation.
9. Voice cloning, likeness generation and posthumous access are separately opt-in, versioned and revocable. None are enabled by default.
10. Posthumous activation is blocked until independent identity/death verification, member instructions, appeal and safeguarding processes are approved.
11. Export, deletion, retention, backup/restore and incident-response procedures must be tested before public launch.
12. No real personal content is to be entered into the preview.

## Required acceptance tests
- User A cannot read, update, enumerate or download User B's stories/media.
- Family member can access only specifically granted resources and actions.
- A family-tree relationship never grants account, story or media access by itself.
- Child-profile records cannot authenticate, message other users or access content outside guardian-approved collections.
- Revocation invalidates future access and previously issued signed URLs are short-lived.
- Invite tokens are stored hashed and expire; invitation email/contact is encrypted at rest.
- A user cannot grant themselves guardian authority.
- AI output includes source provenance; no source means an explicit no-answer.
- AI cannot claim to be the real member or represent generated speech as an original recording.
- Voice/likeness generation is blocked unless a current, purpose-specific consent record exists.
- Withdrawn consent blocks new processing and triggers the approved retention/deletion workflow.
- Scheduled messages do not send until recipient identity, member instructions and delivery policy are verified.
- Backup restore and full member export/deletion are exercised and audited.

## Build sequence
1. Owner approves the dedicated project organization (quoted cost $0/month).
2. Provision dedicated database; verify ACTIVE_HEALTHY.
3. Create migration using Supabase CLI's migration workflow; review draft SQL; run security checks.
4. Build Auth and member account flow.
5. Build private media upload/download service.
6. Build stories and granular family access.
7. Build consent/guardianship workflow.
8. Build scheduled delivery only after verification and legal/policy gates.
9. Add AI retrieval with provenance and strict no-answer behavior last.
10. Security review, end-to-end tests and restore drill before registration opens.
