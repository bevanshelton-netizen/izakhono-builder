# LEGACY VOICE — Adult Pilot API Contract & Permission Matrix

**Classification:** INTERNAL — CONFIDENTIAL — ENGINEERING DESIGN  
**Status:** Proposed interface contract. No endpoints are deployed.  
**Scope:** Adult-only private-family pilot; no child, posthumous or AI persona APIs.

## 1. Contract principles

- All routes require a verified authenticated session unless explicitly labelled as invitation acceptance.
- Tenant identity is resolved from the authenticated membership and server-side resource lookup, never trusted from a client-supplied family ID.
- Every endpoint uses server-side authorisation and database/storage enforcement.
- Denials fail closed and avoid revealing whether another family's resource exists.
- Use stable opaque IDs, request IDs, idempotency keys for mutations and consistent pagination.
- No public listing, profile, archive search or registration endpoints.
- No route may return a permanent media URL or raw storage object key.
- Sensitive actions require step-up authentication and an audit record.
- This contract is a design artefact; it does not assert that any route is operational.

## 2. Session and invitation routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| POST /v1/invitations/accept | Accept a private invitation | Token hash, intended email, expiry, single-use atomic consume, adult verification |
| GET /v1/me | Read own account summary | Active session; minimal profile data |
| POST /v1/me/sessions/revoke-others | Revoke other sessions | Step-up authentication; notify verified channel |
| POST /v1/me/recovery/complete | Complete account recovery | Independent recovery proof; revoke prior sessions/tokens |
| GET /v1/families | List only family spaces where caller has active membership | No global family lookup |
| GET /v1/families/{family}/membership | Read own membership and effective role | Resolve family through authenticated membership |

No unauthenticated endpoint may enumerate invitations, accounts, family spaces or member emails. Invitation delivery uses a neutral message and token is never returned in API logs.

## 3. Family administration routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| POST /v1/families/{family}/invitations | Create an invitation | Admin role, role ceiling, verified recipient email, rate limit, token hash |
| GET /v1/families/{family}/invitations | List invitation status | Admin role; never return token |
| DELETE /v1/families/{family}/invitations/{id} | Revoke invitation | Admin role; immediate revocation |
| GET /v1/families/{family}/members | List permitted member directory | Membership policy; privacy-safe fields |
| PATCH /v1/families/{family}/members/{id} | Change permitted family role/status | Admin role, cannot elevate self beyond authority, audit and notification |
| DELETE /v1/families/{family}/members/{id} | Remove family membership | Admin role plus dispute/ownership safeguards; revoke sessions/grants for that tenant |

Administrators cannot grant themselves content rights that a contributor has not given, cannot change content ownership and cannot override a member's private-item restriction.

## 4. Heritage content routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| GET /v1/families/{family}/people | List visible family-person records | Tenant + discover-metadata grant |
| POST /v1/families/{family}/people | Create person record | Contribute permission; privacy defaults |
| PATCH /v1/families/{family}/people/{person} | Update permitted person metadata | Tenant + edit rights; protect verified fields |
| GET /v1/families/{family}/stories | List visible stories | Tenant + discover-metadata grant; no hidden-item count leakage |
| POST /v1/families/{family}/stories | Create story | Contribute permission; explicit storyteller attribution |
| GET /v1/families/{family}/stories/{story} | Read a story | View grant and all contributor restrictions |
| PATCH /v1/families/{family}/stories/{story} | Edit permitted story fields | Author/editor rights; preserve original and provenance |
| DELETE /v1/families/{family}/stories/{story} | Request deletion | Rights-holder check, legal hold and retention workflow; no hard delete shortcut |
| GET /v1/families/{family}/branches | List visible family branches | Tenant + discover-metadata grant |
| POST /v1/families/{family}/branches | Create branch | Family administration or approved contribution permission |

Do not use a person-tree relationship to infer content permission. Relationship metadata and archive access are separate.

## 5. Media routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| POST /v1/families/{family}/media/upload-intents | Start upload | Active member, contribute grant, quota, type/size checks, short expiry |
| POST /v1/families/{family}/media/{asset}/finalise | Verify completed upload | Tenant/object match, checksum, MIME, malware scan, current grant |
| GET /v1/families/{family}/media/{asset}/access | Obtain playback/download capability | Re-evaluate grant and consent; short-lived capability; action-specific |
| DELETE /v1/families/{family}/media/{asset} | Request asset removal | Contributor/rights-holder check, retention and legal hold |
| GET /v1/families/{family}/media/{asset}/metadata | Read permitted metadata | Discover/view permission; no object key or storage internals |

Originals are immutable after ingest. Edited audio, transcripts, captions, translations and summaries are separate derivative assets with provenance. Do not silently replace the original.

## 6. Permissions and consent routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| GET /v1/families/{family}/permissions | Read caller-visible grants | Own grants or authorised administration scope |
| POST /v1/families/{family}/permissions | Create a grant | Grantor has authority over exact resource and action; cannot exceed their own rights |
| PATCH /v1/families/{family}/permissions/{grant} | Narrow or revoke a grant | Grantor/rights-holder authority; step-up for sensitive grants |
| GET /v1/families/{family}/consents | Read consent records | Subject or authorised privacy role; minimise third-party data |
| POST /v1/families/{family}/consents | Record specific consent | Versioned notice, purpose, asset scope, affirmative action and timestamp |
| POST /v1/families/{family}/consents/{id}/withdraw | Withdraw consent | Subject/rights-holder verification; stop future processing and re-evaluate derivatives |

Consent is not a blanket family permission. Withdrawal must trigger a defined workflow for future access, AI processing, derivative retention and legal exceptions.

## 7. Export, deletion and audit routes

| Method / route | Purpose | Mandatory controls |
|---|---|---|
| POST /v1/families/{family}/exports | Request archive export | Step-up authentication; scope and rights evaluation |
| GET /v1/families/{family}/exports/{job} | Read export job status | Requester and tenant match |
| POST /v1/families/{family}/deletion-requests | Request deletion | Rights-holder check, legal hold and contract review |
| GET /v1/families/{family}/audit | Read permitted audit events | Restricted role; redact secrets and story content |
| POST /v1/me/privacy-requests | Submit access/correction/objection request | Identity verification and case tracking |

Export download is a short-lived, single-purpose delivery capability. Audit endpoints never expose tokens, signed URLs, secret metadata or another member's private content.

## 8. Initial role and permission matrix

Legend: **Own** = only own contribution/account; **Granted** = exact resource grant; **Admin** = family configuration only; **No** = not allowed by role alone.

| Action | Adult contributor | Family administrator | Invited reader | Support operator |
|---|---|---|---|---|
| Read own profile | Own | Own | Own | No |
| Read family member directory | Granted | Admin | Granted | No |
| Invite adult member | No | Admin | No | No |
| Manage family settings | No | Admin | No | No |
| Create own story | Own | Own | If granted | No |
| Edit another person's story | Granted | Granted only if author/right-holder permits | No | No |
| Read private contribution | Own | No | No | No |
| Read shared contribution | Granted | Granted | Granted | No |
| Download original media | Own or explicit grant | Explicit grant only | Explicit grant only | No |
| Change another person's consent | No | No | No | No |
| Revoke own grant | Own | Own grants only | Own grants only | No |
| Export family archive | Own scope / granted scope | Only expressly authorised scope | No | No |
| Access raw family content for support | No | No | No | No standing access |

This matrix is a ceiling, not an automatic grant. Every action still requires current resource-level authorisation and contributor consent. Family administrators are not content superusers.

## 9. Error and response behaviour

Use consistent response categories:
- 400: malformed request or unsupported action.
- 401: no valid authenticated session.
- 403: authenticated but not authorised, where revealing the resource is safe.
- 404: resource absent or deliberately concealed to prevent cross-tenant enumeration.
- 409: conflicting state, such as already-consumed invitation or disputed resource.
- 410: expired invitation or expired export capability.
- 413: file exceeds configured upload limit.
- 415: unsupported or unsafe file type.
- 422: valid request that fails a business rule or consent requirement.
- 429: rate limit exceeded.
- 5xx: generic error with request ID; never return stack traces, SQL, object keys or secret configuration.

The client must not infer hidden content counts from error differences or timing. Log detailed reason codes internally without exposing another family's existence.

## 10. Mandatory adversarial acceptance tests

1. Replace family ID in every route with another tenant's ID; all read/write operations deny.
2. Guess a story, person, asset, export or invitation ID from another family; no existence leakage.
3. Family administrator requests a contributor-private item; deny even if the administrator created the invitation.
4. Contributor grants view but not download; play allowed, download denied.
5. Contributor revokes access while a user has an active session; next request denies within the tested revocation window.
6. Invitation forwarded to a different email; acceptance denied.
7. Reuse, race or replay an invitation token; only one atomic acceptance succeeds.
8. Modify browser role claims or profile metadata; privilege remains unchanged.
9. Use an expired signed media URL; access denied.
10. Attempt upload to a different tenant's storage prefix; denied.
11. Background job processes an item after grant revocation; job stops or suppresses delivery.
12. Request export containing a private contribution; export excludes it or request is denied.
13. Trigger family dispute; contested release is held.
14. Delete account while refresh/session credentials exist; sensitive routes reject revoked sessions.
15. Attempt support browsing without approved case; deny and record alert.

## 11. Explicitly absent from this contract

No endpoints are defined for child login, child messaging, AI conversations, synthetic voice/likeness, death verification, posthumous release, public search, public family profiles or public archive access. Those require separate design, consent, safeguarding, legal and security approvals.

## 12. Release rule

This contract becomes implementation-ready only after the owner approves the dedicated backend environment, the selected identity/storage provider is verified, the threat model and privacy impact assessment are reviewed, and the first database policies are independently tested. No endpoint is considered live until deployed and verified.
