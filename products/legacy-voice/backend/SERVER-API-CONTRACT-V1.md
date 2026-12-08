# LEGACY VOICE — Server API contract (v1 design)

**Status:** implementation contract draft. No endpoints in this document are evidence of a running service. Build only after the dedicated LEGACY VOICE project exists and the security/release gates are approved.

## 1. API boundary

The browser and mobile clients must call an authenticated application API. They must not query the private `legacy_voice` database schema directly. The API is the policy enforcement point between clients, authentication, the database, private object storage and later optional processing services.

Suggested base path: `/api/v1`. This is a logical contract, not a commitment to a particular hosting framework.

### Mandatory request rules
- Require HTTPS.
- Verify the Supabase access token server-side on every protected request; derive `actor_id` from the verified subject claim.
- Never accept a client-provided `actor_id`, `owner_id`, guardian role or permission claim as proof of authority.
- Validate request schema, content type, size and allowed fields. Reject unknown privileged fields.
- Apply rate limits to authentication-adjacent actions, invitations, uploads, exports and sensitive changes.
- Use an idempotency key for operations that create invitations, schedule messages, begin uploads, initiate exports or change billing-related state.
- Return generic authorization failures where detailed responses would disclose another member's resource existence.
- Do not log story bodies, media, tokens, signed URLs, identity documents or unnecessary personal data.

### Standard response envelope
Successful response:
```json
{
  "data": {},
  "meta": {
    "request_id": "server-generated-correlation-id"
  }
}
```

Error response:
```json
{
  "error": {
    "code": "stable_machine_code",
    "message": "Safe, user-readable explanation",
    "request_id": "server-generated-correlation-id"
  }
}
```

Use standard HTTP status semantics: 400 invalid input, 401 missing/invalid authentication, 403 authenticated but not permitted, 404 unavailable or intentionally concealed resource, 409 state conflict, 413 payload too large, 415 unsupported media type, 422 valid syntax but invalid business rule, 429 rate limited, and 5xx unexpected service failure. Never return SQL, stack traces, secrets or internal policy details.

## 2. Capability map

| Capability | Endpoint | Initial pilot |
|---|---|---|
| Current member profile | `GET /me` | Include |
| Update own profile | `PATCH /me` | Include |
| Record consent event | `POST /me/consents` | Include |
| List own stories | `GET /stories` | Include |
| Create/update own story | `POST /stories`, `PATCH /stories/{id}` | Include |
| Archive/delete own story | `POST /stories/{id}/archive`, `DELETE /stories/{id}` | Include after deletion semantics |
| Begin media upload | `POST /media/upload-sessions` | Include after quarantine pipeline |
| Complete media upload | `POST /media/upload-sessions/{id}/complete` | Include after quarantine pipeline |
| Request media download | `POST /media/{id}/download-session` | Include after authorization tests |
| Create family space | `POST /families` | Optional adult pilot |
| Invite family contributor | `POST /families/{id}/invitations` | Optional adult pilot |
| Accept/revoke invitation | `POST /invitations/{token}/accept`, `POST /invitations/{id}/revoke` | Optional adult pilot |
| Manage collection grants | `PUT /families/{id}/grants/{grantId}` | Include only after policy tests |
| Request personal export | `POST /exports` | Include before paid onboarding |
| Check export status/download | `GET /exports/{id}`, `POST /exports/{id}/download-session` | Include before paid onboarding |
| Future messages | `/future-messages` | Excluded from first pilot |
| Guardianship/continuity | `/continuity-instructions` | Excluded from first pilot |
| Death verification/release cases | `/continuity-cases` | Excluded from first pilot |
| AI archive conversation | `/ai/conversations` | Excluded; separate future approval |
| Billing/subscriptions | I-Pay-owned integration boundary | Excluded until billing design and mandates approved |

The initial pilot is synthetic-data first, adult-only and invitation-only. Start with profile, consent, private written/voice story metadata and export. Do not turn on family invitations or media upload until their specific controls pass.

## 3. Endpoint contracts

### Member profile
- `GET /me`: return only the authenticated member's profile and safe account state.
- `PATCH /me`: allow an explicit allowlist of editable profile fields. Ignore no privileged fields silently; reject them.
- The client cannot change member state, verified identity, legal status, guardian status or billing mandate state through this endpoint.

### Consent
- `POST /me/consents`: append a versioned consent event with `purpose`, `scope`, `granted`, `consent_version`, `capture_method` and server timestamp.
- Consent categories remain separate: family sharing, transcription, translation, analytics, AI archive search, voice cloning, likeness generation and posthumous access.
- Withdrawal is a new auditable event; do not overwrite the historical grant. The processing pipeline must check current effective consent before each new processing action.
- Do not accept a generic “all uses” consent for AI, voice/likeness or posthumous processing.

### Stories
- `GET /stories`: return only stories owned by the actor or explicitly granted for the requested action.
- `POST /stories`: create a draft owned by the authenticated actor. Server assigns owner and timestamps.
- `PATCH /stories/{id}`: authorize against the stored owner and current state. Do not allow client changes to ownership, provenance, audit history or consent.
- `POST /stories/{id}/archive`: archive without silently destroying the original.
- `DELETE /stories/{id}`: start the documented deletion workflow. Return a deletion job/reference; do not claim immediate removal from backups or legally retained records.

### Media upload and download
1. Client requests an upload session with declared file name, size, media type and story association.
2. API verifies actor, story ownership, purpose-specific consent, quota and file policy.
3. API creates a random, short-lived upload capability restricted to one object key and one method.
4. Object lands in a private quarantine area. It is not downloadable, playable, transcribable or AI-readable.
5. A trusted worker verifies signature/MIME, size, malware scan and processing policy.
6. Only an accepted object is promoted to the private archive and linked to the story.
7. Download session rechecks current permission and consent, then issues a short-lived URL for one exact object.
8. Revocation blocks future sessions; existing URLs must expire within the documented maximum exposure window.

Do not accept a client-supplied storage path as authority. Do not expose bucket listing. Do not use public buckets.

### Family and invitations
- Family space membership is not a universal content grant.
- Invitation tokens must be cryptographically random, stored hashed, single-use, purpose-bound and expiring. Invitation contact details are protected at rest.
- Acceptance must bind the invitation to the intended verified recipient. Do not allow a forwarded token to silently add a different person.
- Grants specify resource scope and permitted actions; default is no access.
- A contributor's private story remains private even if a family-space administrator requests it.
- Guardian role is not available as a self-selected family role; it requires the separately approved verification process.

### Export
- `POST /exports`: create an export job for the authenticated member's own archive and only those shared items the member is entitled to export.
- The job writes a manifest containing asset IDs, original/derivative labels, checksums, timestamps, provenance and permissions metadata where appropriate.
- Export download is authenticated, expires and is audited.
- Family-wide export must not sweep in other members' private contributions.
- Export must be tested before paid onboarding and cancellation flows.

## 4. Authorization decision sequence

For every resource operation, the server should:

1. Verify access token and derive actor identity.
2. Load the target resource by opaque identifier without leaking cross-member existence.
3. Confirm resource state permits the requested operation.
4. Resolve owner and contributor rights.
5. Resolve current explicit access grants for the exact resource and action.
6. Check relevant consent, withdrawal, subject restrictions and any legal/safeguarding hold.
7. Check family context and child-safety restrictions where relevant.
8. Execute the minimum required operation in a transaction or trusted service boundary.
9. Append an audit event for sensitive reads, writes, grants, exports and administrative actions.
10. Return only the fields required by the client.

Any missing, conflicting, expired or disputed condition denies the operation. Service-role database access does not skip this sequence.

## 5. Audit event minimum

For sensitive actions, record:
- event ID and server timestamp;
- authenticated actor ID and actor type;
- action and target resource type/ID;
- decision (allowed/denied) and stable reason code;
- request correlation ID;
- relevant consent/grant/instruction version IDs;
- trusted service identity for background jobs.

Do not put raw content, media, authentication tokens, signed URLs or full identity documents into the audit record. Audit retention and correction/deletion rules require legal and privacy approval.

## 6. First-pilot feature flags

All flags default off in production until acceptance evidence is recorded.

| Flag | Default | Enable condition |
|---|---|---|
| `member_accounts` | Off | Dedicated project, auth and account recovery tested |
| `private_text_stories` | Off | Ownership isolation, consent and export tests pass |
| `voice_recording` | Off | Private media pipeline, quarantine and restore tests pass |
| `family_invitations` | Off | Recipient binding, expiry, revocation and grant tests pass |
| `minor_profiles` | Off | Separate safeguarding and age/privacy review approved |
| `scheduled_messages` | Off | Delivery verification, cancellation and timezone tests pass |
| `continuity_release` | Off | Legal policy, independent verification and dual review operational |
| `ai_archive` | Off | Specific consent, provenance, red-team and kill-switch review approved |
| `voice_or_likeness_generation` | Off | Separate legal, ethical and consent review approved |

Flags must be enforced server-side. Hiding a button in the UI is not a security control.

## 7. Pilot sequence and exit criteria

### Pilot 0 — Synthetic-data integration
- Provision dedicated project only after the plan/cost blocker is resolved.
- Apply reviewed migrations through version-controlled Supabase CLI migrations.
- Build auth, profile, consent, private text stories and audit trail.
- Use synthetic records only.
- Pass cross-account isolation, token, consent, export and restore tests.

### Pilot 1 — Small adult-only invitation cohort
- Written participant agreement and privacy notice.
- No child accounts, posthumous workflows, AI persona, voice cloning or automatic message release.
- Enable only the features with passed acceptance tests.
- Monitor support burden, access failures, export completion, consent withdrawal and storage/processing cost.

### Pilot 2 — Media and family collaboration
- Add quarantine-backed voice/photo/video uploads and granular invitations.
- Complete malware, signed URL, revocation, contributor ownership and family isolation tests.
- Review family disputes and safeguarding support process before widening cohort.

### Later gated releases
- Heritage Books and assisted concierge workflows after source permissions and print/export rights are clear.
- Scheduled milestone messages after recipient and delivery verification.
- Continuity and posthumous guardianship only after legal policy, identity/death verification, appeal and dual-approval operations are approved.
- AI archive search, then any generative identity feature only as a separate opt-in programme.

## 8. Definition of done for API v1

API v1 is not complete until:
- OpenAPI or equivalent machine-readable contract is published and reviewed.
- Each route has request/response schemas and negative authorization tests.
- No route accepts caller-supplied identity or privileged role as authority.
- Idempotency and rate limiting are tested for applicable operations.
- Audit coverage is verified for sensitive operations.
- Errors do not leak internal data.
- Export, deletion, backup restore and incident procedures are exercised.
- The release record identifies commit, project, environment, reviewers, test evidence and enabled feature flags.

**This document defines what must be built. It does not claim that the API, database, storage pipeline or any feature is running.**
