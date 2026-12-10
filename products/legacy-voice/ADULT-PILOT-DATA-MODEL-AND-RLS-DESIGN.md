# LEGACY VOICE — Adult Pilot Data Model and Row-Level Security Design

**Classification:** INTERNAL — CONFIDENTIAL — DESIGN ONLY  
**Status:** Proposed schema and policy blueprint. Not a migration, deployed database, security certification or production control.  
**Scope:** Invitation-only adult-family pilot. Synthetic test data only until the release gates are met.

## 1. Non-negotiable design rules

1. Every family environment is a separate tenant. A user may belong to more than one family, but membership in one family never implies access to another.
2. Authentication identifies an account; it does not itself grant access to a family or contribution.
3. Access is denied unless an active membership, role and resource-level permission explicitly allow the requested action.
4. A contributor's private contribution is private to that contributor unless they explicitly share it with named people or a defined family collection.
5. Family administrators manage only the authority explicitly delegated to them. They cannot silently take ownership of another person's content or override a contributor's private setting.
6. Support operators have no standing content access. Any exceptional support access must be time-limited, ticket-bound, approved, audited and visible in the audit record.
7. Media objects remain in private storage. Database rows never expose permanent public object URLs.
8. Consent, ownership/rights, access permissions and continuity instructions are separate records with separate lifecycles.
9. No child accounts, child messaging, AI conversations, synthetic voice/likeness, posthumous release automation or public discovery in this pilot.
10. This schema must be implemented only in a dedicated LEGACY VOICE project after explicit owner approval. Never use the shared IZAKHONO WebStart Supabase project.

## 2. Logical entities

| Entity | Purpose | Tenant boundary |
|---|---|---|
| user_accounts | Authenticated adult identity reference and account status | Global identity; no heritage content |
| family_spaces | One isolated family environment and its lifecycle | Root tenant |
| family_memberships | User-to-family membership, role and status | family_id |
| family_invitations | Hashed, single-use, expiring, email-bound invitation | family_id |
| family_people | People represented in family history; not automatically login accounts | family_id |
| collections | Named archive groupings and their visibility defaults | family_id |
| heritage_records | Stories, memories, letters, documents, transcripts and metadata | family_id |
| record_permissions | Explicit grants to users or collections for one record | family_id + record_id |
| media_assets | Private object metadata, checksum, processing and retention state | family_id |
| record_media | Join between records and media assets | family_id |
| consent_records | Purpose-specific consent and withdrawal history | family_id + subject |
| continuity_instructions | Member-authored future handling instructions | family_id + member |
| audit_events | Append-only security and administrative event trail | family_id where applicable |
| export_jobs | Controlled export request, status, expiry and audit linkage | family_id + requester |
| support_access_grants | Exceptional, time-boxed support access approvals | family_id + ticket |

## 3. Proposed relational shape

- family_spaces 1—many family_memberships
- family_spaces 1—many family_invitations
- family_spaces 1—many family_people
- family_spaces 1—many collections
- family_spaces 1—many heritage_records
- heritage_records 1—many record_permissions
- heritage_records many—many media_assets through record_media
- family_spaces 1—many consent_records
- family_memberships 1—many continuity_instructions
- family_spaces 1—many audit_events
- family_spaces 1—many export_jobs

All tenant-owned tables carry a non-null family_id. Child tables also carry enough parent identifiers to enforce same-tenant references using composite foreign keys, rather than trusting application code alone.

## 4. Key field requirements

### family_spaces
- id: UUID primary key
- display_name: private family label
- status: provisioning | active | suspended | closing | closed
- created_by_user_id: authenticated adult creator
- created_at, updated_at
- no public slug or public discovery field

### family_memberships
- id, family_id, user_id
- role: owner | family_admin | adult_contributor | invited_reader
- status: invited | active | suspended | revoked
- joined_at, revoked_at
- unique active membership constraint on (family_id, user_id)
- role changes recorded in audit_events

### family_invitations
- id, family_id, invited_email_normalized
- token_hash only; never store raw invitation token
- intended_role, expires_at, accepted_at, revoked_at
- created_by_membership_id
- single-use acceptance and email match required
- raw token shown once to the inviter and never logged

### family_people
- id, family_id, display_name, relationship_label (optional)
- profile_visibility and profile_subject_consent state
- linked_user_id nullable and only after a verified, accepted adult invitation
- no child login credentials, contact details or direct messaging fields

### collections
- id, family_id, title, description
- visibility: private_to_creator | named_members | family_shared
- created_by_membership_id
- visibility changes audited

### heritage_records
- id, family_id, collection_id nullable
- created_by_membership_id, subject_person_id nullable
- record_type, title, body or structured metadata
- visibility: private_to_creator | named_members | family_shared
- lifecycle: draft | active | archived | deletion_pending | deleted
- source_provenance, created_at, updated_at
- original source and derivative/transcript metadata kept distinct

### record_permissions
- id, family_id, record_id
- grantee_membership_id or grantee_collection_id (exactly one)
- permission: read | comment (comment disabled in initial pilot unless separately reviewed)
- granted_by_membership_id, granted_at, expires_at, revoked_at
- no implicit access from family_admin role

### media_assets
- id, family_id, uploaded_by_membership_id
- private_storage_key, original_filename, detected_mime_type, byte_size
- sha256_checksum, scan_status, processing_status
- retention_class, created_at, deleted_at
- private_storage_key is never exposed as a public URL
- downloads use short-lived, server-authorised signed URLs after permission checks

### consent_records
- id, family_id, subject_membership_id or subject_person_id
- purpose, scope, consent_status, consent_text_version
- captured_at, withdrawn_at, evidence_reference
- consent must be purpose-specific; no bundled consent for AI, publicity, voice cloning or unrelated processing

### continuity_instructions
- id, family_id, member_membership_id
- instruction_version, selected_material_scope, named_guardian_membership_id
- effective condition, verification requirements, status
- no automated release solely because a date or account inactivity threshold has elapsed

### audit_events
- id, family_id nullable, actor_user_id nullable
- actor_type, action, resource_type, resource_id
- outcome, reason_code, request_id, occurred_at
- append-only to application roles; secrets and full content bodies excluded

## 5. Row-level security policy model

RLS must be enabled and forced where supported on every tenant-owned table. Policies must use a trusted server-side identity context and narrowly scoped helper functions. Do not trust user-supplied family_id, role, owner_id or permission claims from browser payloads.

### Read rule
A user may read a tenant row only when:
- the authenticated user has an active membership in the row's family; and
- the resource is private to that contributor and the user is its creator, OR
- an explicit unrevoked record permission grants read, OR
- the collection/resource is family_shared and the user's active membership role is permitted by the approved policy.

### Write rule
- Adult contributors may create records in their own family space, subject to membership status and allowed record types.
- Contributors may edit or delete their own records according to lifecycle rules.
- Family admins may manage invitations and membership administration within their delegated scope, but may not rewrite content ownership or override private-record permissions.
- Only the record creator may grant or revoke permissions on that record, except for a narrowly defined, audited legal/security process.
- No client role may write audit_events directly.

### Invitation rule
- Invitation creation requires active owner or family_admin membership.
- Acceptance requires authenticated email equality, unexpired token hash, unused invitation and active family status.
- Acceptance is atomic; concurrent redemption must result in one success only.
- Revocation invalidates the invitation immediately.

### Media rule
- Storage buckets are private.
- Object paths include an opaque tenant identifier and random asset identifier; do not embed names or email addresses.
- Upload authorisation checks active membership, allowed size/type and quota.
- Download authorisation checks the parent record's current permission at request time.
- Signed URLs have short expiry and are not treated as durable access grants.
- Malware scanning and file-type verification occur before an asset becomes available.

### Support rule
- Support access is denied by default.
- A support grant must reference a ticket, named operator, approver, scope, start and expiry.
- Access is read-only unless a separate, documented action is approved.
- Every access is audited; grant expiry is enforced server-side.

## 6. Mandatory adversarial policy tests

1. User A from Family A cannot select, update or delete any Family B row by changing a UUID.
2. A revoked member immediately loses access, including access to previously issued signed URLs after their short expiry.
3. Family admin cannot read a contributor-private record without an explicit grant.
4. A family member cannot enumerate other members' private records by guessing record IDs.
5. An invitation cannot be accepted by a different email address.
6. An expired, revoked or already-used invitation cannot be redeemed.
7. Two simultaneous invitation redemption requests cannot create duplicate memberships.
8. A user cannot assign themselves owner or family_admin role through a client request.
9. A media object cannot be downloaded by guessing its storage key.
10. A record permission cannot reference a grantee from another family.
11. A support operator without an active grant cannot read heritage content.
12. An expired support grant cannot be reused.
13. A consent withdrawal blocks future processing for that purpose.
14. An export job cannot include records the requester is not permitted to read.
15. A user in two families cannot cross-read content between those families.
16. Client roles cannot insert, update or delete audit events.
17. No policy exposes family names, people or archive contents through unauthenticated queries.
18. A deleted or closing family cannot accept new invitations or new content.
19. A storage object without a valid media_assets row is inaccessible.
20. No AI, voice synthesis or posthumous release endpoint exists in the adult pilot API.

## 7. Implementation sequence — not yet authorised for provisioning

1. Obtain explicit owner approval for a dedicated LEGACY VOICE backend project and confirm the owned-infrastructure assessment.
2. Confirm hosting, data-residency, subprocessors, backups, recovery objectives and secrets management.
3. Review the data model with privacy/security counsel and complete a data-protection impact assessment.
4. Implement schema with composite tenant foreign keys and least-privilege database roles.
5. Implement RLS policies and automated adversarial tests before any real family data.
6. Implement invitation, authentication, revocation and account recovery flows.
7. Implement private media upload, malware scanning, authorised downloads and restore tests.
8. Implement consent, export, deletion and audit workflows.
9. Complete independent security review and incident-response rehearsal.
10. Conduct an adult-only synthetic-data test, then a separately approved small family pilot under signed agreements.

## 8. Explicit current limitations

This document does not create a database, project, storage bucket, user account, API endpoint, migration or security control. It is a design artifact only. No production readiness, certification, legal compliance or successful penetration test is claimed.

**Release rule:** No real family information enters the prototype or any backend until dedicated infrastructure, authentication, tenant isolation, permissions, consent, audit, backup/restore, export/deletion and independent review have been implemented and verified.
