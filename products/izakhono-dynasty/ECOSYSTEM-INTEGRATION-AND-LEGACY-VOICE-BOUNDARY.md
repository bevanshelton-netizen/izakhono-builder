# DYNASTY ecosystem integration — THE 100 DYNASTIES and LEGACY VOICE

**Status:** Product and architecture direction. No cross-product integration is deployed by this document.

## One commercial programme, distinct product boundaries

The programme is organised as follows:

| Layer | Name | Primary responsibility |
|---|---|---|
| Founding-family programme | THE 100 DYNASTIES | Invitation, qualification, relationship stewardship and private cohort |
| Core platform and service | IZAKHONO DYNASTY | Family continuity, roles, responsibilities, entities, institutional knowledge, decision lineage and stewardship rehearsal |
| Heritage product | LEGACY VOICE | Family stories, recordings, family history, future messages and intergenerational heritage |

This avoids duplicate sales propositions while preserving the separate purpose and governance of each product.

## Why LEGACY VOICE is complementary, not a module to absorb

LEGACY VOICE already has a draft member-studio concept, adult-pilot API contract, data-model/RLS design, privacy inventory, threat model, release gates and explicit ownership/infrastructure separation requirements in PR #974.

Its distinctive domain is personal and family heritage. DYNASTY's domain is institutional continuity and stewardship. They may reference each other only through an explicit, consented, audited integration.

The existing LEGACY VOICE draft requires independent product governance, dedicated infrastructure boundaries, separate identity, storage, keys, billing, privacy operations and supplier agreements. It also excludes KORA operational accounts and shared KORA customer data by default. These restrictions remain binding.

## Permitted future integration pattern

A future integration may provide a user-controlled link or reference between a DYNASTY knowledge item and a LEGACY VOICE collection, subject to all of the following:

1. Separate product tenancy and separate authentication/authorisation remain intact.
2. The person contributing the heritage material controls whether it is linked or shared.
3. The integration uses a narrowly scoped, revocable, time-limited grant; no family relationship or DYNASTY administrator role grants LEGACY VOICE access.
4. Each product re-checks its own permission at access time. A cached grant must not survive revocation beyond the documented revocation window.
5. No raw media, voice recording, transcript, private story or permanent storage URL is copied into DYNASTY by default.
6. Only minimum metadata and a stable opaque reference may cross the boundary where necessary.
7. Both sides record the purpose, actor, resource, grant, revocation and access event in their own audit systems.
8. Export, correction, deletion, retention, legal hold and service-exit processes are coordinated without one product silently overriding the other's obligations.
9. Cross-border processing, controller/operator roles, lawful basis and data-subject rights are assessed for each relevant jurisdiction.
10. Integration is disabled until independently tested and explicitly approved.

## Product experience

Within DYNASTY, a future "Family Heritage" reference may show that a family has chosen to connect a LEGACY VOICE collection. It should display only approved metadata, such as collection label, contributor-approved description, permission status and link availability. It must not expose story content or audio merely because a person is a family member, trustee, executive or DYNASTY administrator.

Within LEGACY VOICE, a future optional "Institutional history" reference may point to a DYNASTY decision or historical record only when the author/rights-holder explicitly grants that scope. LEGACY VOICE must not become an employee or family-office surveillance archive.

## Initial pilot boundary

The first paid DYNASTY diagnostics should not require LEGACY VOICE accounts, recording uploads or cross-product integration. The first LEGACY VOICE pilot should remain adult-only and invitation-only, using synthetic data until its own privacy, legal, security and infrastructure gates pass.

Keep children, synthetic voice/likeness, AI personas, automated posthumous release and death-triggered access outside the initial pilot. Any later proposal requires separate safeguarding, legal, consent and security design.

## Technical release gates

Before any integration:

- Verify independent product ownership and authorised signatories.
- Verify dedicated infrastructure and tenant isolation for each product.
- Complete data-flow mapping and a privacy impact assessment.
- Define the exact data exchanged and prohibit broad database federation.
- Define scoped tokens or equivalent delegated authorisation, expiry, revocation and replay protection.
- Test cross-tenant and cross-product access denial, including after revocation.
- Verify audit integrity, backup/restore, export and deletion behaviour.
- Complete independent security testing and jurisdiction-specific legal review.
- Obtain explicit product-owner approval and affected contributor consent.

No integration is live until it is deployed and tested in the actual IZAKHONO-controlled runtime. A design document or preview does not prove operational capability.

## Existing work references

- DYNASTY founding pilot: PR #1207.
- LEGACY VOICE adult member-studio and secure foundation draft: PR #974.
- THE 100 DYNASTIES programme: this strategy package.

These pull requests are drafts. Do not merge or onboard families merely because the concepts are documented.
