# LEGACY VOICE — Private Family Studio Preview

This is an internal member-experience UI prototype for a **private, invitation-only family heritage platform**. It is not a public consumer product. This static prototype has no real authentication or access control and must never be used with real family information.

## Product promise
LEGACY VOICE is designed to be a useful family heritage service throughout life—not a death-care product and not a paywall around a person's own memories. Members should receive practical value from their first session, and the archive should become more meaningful as they add stories and invite family.

## Private family engagement model

The confidential commercial framework is documented in `../PRIVATE-FAMILY-SERVICE-AND-PRESERVATION-SCHEDULE.md`. There is no public pricing page, public plan comparison, open registration or self-service checkout. Family engagements are privately scoped, quoted and governed by a written agreement.

## Customer value principles
- Every contracted family engagement includes original-file retrieval and a usable export path; cancellation must not trap family memories.
- No surprise fees for basic access, downloading originals or exercising privacy rights.
- Clear storage and member limits in the confidential proposal and signed agreement; no unlimited AI or media promises until unit economics support them.
- AI features, voice/likeness generation and AI conversations are excluded from the initial adult pilot; any later proposal requires separate approval and purpose-specific consent.
- Family access is granular and revocable; a family agreement never means automatic access to every member's private content.
- Any recurring private family agreement must state the total amount, billing frequency, collection date and cancellation terms clearly.
- Any privately sponsored family engagement must state exactly what is included, who pays and that the sponsor receives no archive access.

## Scope in this release
- Responsive member dashboard shell with premium ivory / botanical green / champagne palette and metallic-silver accents.
- Navigation concept for overview, recording studio, stories, photo memories, scheduled messages, family circle, guardianship, permissions and profile.
- Multi-generational heritage preview covering a family heritage tree, family timeline, voices of elders, traditions and knowledge, letters to future generations, Heritage Books and an age-appropriate descendant journey.
- Sample content only; all sample records and counts are illustrative.
- Explicit preview disclosures wherever a member-facing function is not connected.

## Multi-generational family heritage

LEGACY VOICE is designed to preserve stories, voices, photographs, traditions and wisdom for children, grandchildren, great-grandchildren and future generations—not only to provide a posthumous archive.

See:
- `../MULTI-GENERATIONAL-FAMILY-HERITAGE.md` — family heritage tree, generational storytelling, descendants' experience, family contributions, future messages and responsible AI.
- `../POSTHUMOUS-CONTINUITY-AND-GUARDIANSHIP.md` — member-directed continuity instructions, guardians, beneficiaries, death verification, access safeguards and preservation after death.

Grandchildren and great-grandchildren do not automatically receive access solely because of family relationship. The member's documented permissions, contributor rights, verification and applicable law govern access. Child access requires additional safeguarding and privacy review.


## Generational experience added to the dashboard preview

The dashboard now includes dedicated concept views for:
- **Our Family Heritage** — family-tree navigation, generational timeline, elders' voices, traditions and the family knowledge library.
- **Letters to the Future** — messages for grandchildren, great-grandchildren and future family milestones, with recipient and release rules explained.
- **Continuity Instructions** — a future concept preview only. Guardian nomination, beneficiary handling, posthumous access and AI consent are not part of the initial adult pilot.

These are static experience previews with illustrative content. They do not save instructions, verify guardians, send messages, establish legal beneficiary status or release posthumous content. Child access, AI conversations and posthumous release are explicitly excluded from the initial adult-only pilot.


## Excellence and international quality standards

See `../GENERATIONS-EXPERIENCE-EXCELLENCE-BUILD-BLUEPRINT.md` for the end-to-end experience standard, data model, permissions, descendant experience, release sequence, security requirements and acceptance tests.

See `../INTERNATIONAL-QUALITY-TRUST-AND-PRODUCT-STANDARD.md` for the international product, privacy, security, accessibility, AI governance, jurisdiction-readiness and independent-assurance targets. These are target standards, not certifications or evidence that controls are already operational.

See `../PRIVATE-FAMILY-PLATFORM-ARCHITECTURE-AND-SECURITY-DESIGN.md` for the proposed tenant model, identity and invitation flows, permission precedence, private media lifecycle, audit design, threat model and release gates. This is a design document only; no backend or database has been provisioned.

See `../SECURITY-THREAT-MODEL-AND-INCIDENT-RESPONSE-PLAYBOOK.md` for the abuse-case register, mandatory security gates, severity-based incident response, family communications, recovery exercises and unresolved risk approvals. This is a proposed playbook; monitoring, response staffing, backups and incident operations are not live.

See `../ADULT-PILOT-API-CONTRACT-AND-PERMISSION-MATRIX.md` for the proposed adult-pilot API surface, action-level permission matrix, error behaviour and adversarial acceptance tests. No API routes are deployed.

See `../ADULT-PILOT-DATA-MODEL-AND-RLS-DESIGN.md` for the proposed tenant data model, row-level security rules, private media controls and adversarial policy tests. This is a design only; no database or RLS policies are deployed.

See `../ADULT-PILOT-PRIVACY-DATA-INVENTORY-AND-RETENTION-REGISTER.md` for the proposed data inventory, minimisation rules, retention decisions, deletion lifecycle and privacy-impact-assessment questions. This is a decision register, not a completed DPIA or approved retention schedule.

Both documents are implementation standards, not evidence that the services are live.

## Private access boundary

The prototype is not authentication. The Vercel project has deployment-level SSO protection enabled for all deployment targets. Before real family onboarding, implement application-level authentication, family-level tenant isolation, verified invitations, role-based access and audit logging. A Vercel team login is only a developer/owner deployment gate; it is not the final family-member sign-in system.

## Safety boundary
This is a static, interactive UI preview. It does **not** create accounts, capture microphone/camera media, upload files, store member data, invite family members, schedule or send messages, activate guardianship, collect payments or provide AI voice/likeness conversations. Do not enter real personal or family information. No real member data is included.

## Confidential family service schedule

`../PRIVATE-FAMILY-SERVICE-AND-PRESERVATION-SCHEDULE.md` is an internal-only framework for private family engagements, confidential quotations, preservation terms, family authority, billing and release gates. Do not publish it or expose it through a public site.

## Next engineering gates
1. IZAKHONO-owned runtime and source-of-truth provisioning.
2. Threat model, privacy architecture, encryption, backup/restore and access-control review.
3. Implement the family heritage data model: flexible relationship labels, family branches, contributor attribution, story-to-person links, timeline events and per-collection permissions.
4. Keep child accounts and child access outside the initial pilot; require separate safeguarding, privacy and legal approval before any later child experience.
5. Member authentication and verified account recovery.
6. Private media storage with direct secure uploads and retention/export/deletion workflows.
7. Keep AI, voice/likeness and posthumous AI features disabled and out of the initial pilot; any future programme requires separate owner approval and purpose-specific consent.
8. AI provenance controls: distinguish source recordings from generated responses; no unsupported answer generation.
9. Adult-only family invitations and role-based permissions for the initial pilot; guardian verification and member-defined posthumous release instructions remain future, separately approved work.
10. Complete private-family architecture, threat model and privacy impact assessment.
11. Provision a dedicated backend only after owner approval and the IZAKHONO-owned infrastructure assessment.
12. Implement and independently test the adult-only invitation pilot before any real family onboarding.

External hosting, if used for a preview, remains a reversible fallback and not the system of record.


## Release gates and operations

See `../backend/RELEASE-GATES-AND-OPERATIONS.md` for environment separation, authorization, media ingestion, consent and provenance, minor safeguarding, continuity release, AI restrictions, incident response, recovery and pre-launch acceptance tests. This is an engineering gate document, not evidence that the controls are implemented or that the service is live.

- `../backend/SERVER-API-CONTRACT-V1.md` — version-one server API boundary, endpoint contracts, authorization sequence, audit requirements, feature flags and staged pilot sequence.


## Release package

See `../RELEASE-PACKAGE-1.0.md` for the release-candidate package inventory, deployment position, mandatory production gates and release decision. This package is preview-only; it is not production approval.


## Preview boundary checks

Run `npm run legacy-voice:preview-check` from the repository root before changing or publishing the static preview. The check verifies the no-index boundary, absence of browser capture/storage/network integrations, absence of client service-role credentials, private-schema/RLS expectations and documented API/release safeguards. It is a static regression check, not a penetration test, deployment test or production security approval.

The static boundary regression check is wired into GitHub Actions at `.github/workflows/legacy-voice-preview-check.yml`. A workflow run must be visible and successful before it is treated as a passed CI gate; source-level preflight review alone is not CI evidence.
