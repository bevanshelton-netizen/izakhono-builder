# LEGACY VOICE — Generations Experience: Excellence Build Blueprint

Status: implementation blueprint and release contract. The current member studio remains a static prototype. This document defines the product and engineering work required to turn the multi-generational promise into a safe, durable service.

## 1. Product ambition

Build a trusted family heritage platform that is useful during life and meaningful to descendants decades later. A grandchild or great-grandchild should be able to discover an ancestor's own recorded voice, understand the context of a photograph, explore family traditions, and learn from lived experience—only where the contributor's permissions allow it.

**Brand promise:** Your life. Your voice. Your story. Our generations.

This is a living heritage product, not a funeral or death-care service. Posthumous continuity is one part of the member-directed lifecycle, not the entire product.

## 2. Experience pillars

1. **My Legacy Studio:** simple guided capture of voice, video, writing, photographs, documents and artefacts.
2. **Family Heritage:** a flexible family tree, family branches, timelines, people, places and cultural knowledge.
3. **Voices of Our Elders:** original recordings preserved as originals, with separately labelled transcripts, translations and editorial notes.
4. **Traditions & Knowledge:** recipes, languages, music, craft, work skills, sayings, celebrations and practical wisdom.
5. **Letters to the Future:** messages for named descendants, milestones or carefully defined future recipient groups.
6. **Generational Discovery:** an age-appropriate way for authorised grandchildren and great-grandchildren to browse, listen, learn and contribute.
7. **Heritage Books & Audio Editions:** professionally edited print and digital outputs that link back to original source material where authorised.
8. **Continuity & Guardianship:** member-defined instructions, verified roles, posthumous release controls, export and preservation choices.

## 3. Non-negotiable experience standards

- Start with a guided first-story journey; avoid overwhelming new members with a blank archive.
- Every story can carry context: who told it, when it was recorded, the period described, optional place, language, related people, family branch and permissions.
- Preserve the original file as immutable source material. Store transcripts, translations, summaries, edited versions and AI outputs as separate derivative assets with provenance.
- Use flexible family relationship labels, including biological, adoptive, blended, chosen and guardian relationships. Never assume a family structure.
- A family tree is a storytelling aid, not proof of legal parentage, identity, inheritance or entitlement.
- The storyteller, uploader, photographer, editor and people depicted may be different individuals; record those roles distinctly.
- Family relationship alone never grants access. Permissions apply by person, collection, media item, action and time period.
- Provide private access levels only: contributor-private, named invited adults, and expressly authorised family collections. No public content or public discovery.
- All original files must have a practical export path. No hostage archive.
- No unlimited storage, permanent preservation or 100-year promise without measured costs, funded reserves, tested backups and continuity governance.
- Keep AI disabled by default. No posthumous voice/likeness recreation without separate, explicit, informed, specific consent made while the person is alive and approved legal/security controls.

## 4. Descendant experience

### Grandchildren
- A curated “Discover my family” landing page.
- Browse approved stories by person, family branch, theme, era or place.
- Listen to the original voice recording where authorised.
- View photographs with the storyteller's own captions and context.
- Read approved transcripts and translations.
- Learn family recipes, sayings, language, music, craft and traditions.
- Submit a story or question only through approved family contribution workflows.

### Great-grandchildren and later generations
- A clear generational timeline and family-branch navigation.
- Source labels showing who created each item and whether it is original, transcribed, translated, edited or AI-assisted.
- Explanations of uncertainty: “family recollection”, “documented source”, “date approximate”, “relationship unverified”.
- Context cards explaining historic place names, family terms and cultural practices without inventing facts.
- Downloadable, accessible family heritage editions where the recipient has permission.

### Children and minors
- Guardian-managed accounts and age-appropriate collections.
- No open direct messaging with unknown adults.
- No sensitive family-history content by default.
- No direct AI persona interaction by default.
- Child privacy, safeguarding, consent and age-appropriate design review before any minor-facing release.

## 5. Data architecture requirements

The future isolated LEGACY VOICE backend should support, at minimum, the following conceptual entities. Final schema must be threat-modelled and reviewed before migration:

- `members`: authenticated account and member profile.
- `family_spaces`: separately owned family heritage spaces.
- `family_people`: person records with chosen display names and privacy status.
- `family_relationships`: relationship type, source, verification status, visibility and effective dates.
- `family_branches`: user-defined family groupings.
- `stories`: narrative metadata and storyteller attribution.
- `media_assets`: private originals and derivatives, checksums, format, size, encryption metadata and provenance.
- `story_people` / `story_places` / `story_events`: contextual links with visibility controls.
- `contributions`: contributor, uploader, editor, photographer and subject roles.
- `consent_events`: purpose-specific, versioned consent and withdrawal records.
- `access_grants`: principal, resource, action, scope, expiry and revocation.
- `family_invitations`: invitation status, expiry and verified acceptance.
- `future_messages`: recipient, trigger, content, delivery rule, alternate route and cancellation state.
- `guardianships`: nominated roles, verification and limits.
- `continuity_instructions`: versioned member-authenticated instructions.
- `death_verification_cases`: restricted evidence metadata, reviewers, decisions and disputes; minimise stored evidence and restrict access.
- `posthumous_release_cases`: approved resources, recipient, legal basis, dual review and audit history.
- `ai_derivatives`: model/version, source asset IDs, prompt/purpose metadata, consent basis and generated-output provenance.
- `audit_events`: append-only security and access history.
- `export_jobs`, `retention_policies` and `deletion_requests`: portability and lifecycle controls.

Do not store death certificates or identity documents in general media storage. If legally necessary, keep minimal evidence in a separate restricted evidence vault with retention limits and audited access.

## 6. Permissions model

Use server-enforced, deny-by-default authorisation. The UI is never the security boundary.

A grant must specify:
- who receives access;
- which member, family space, collection or item it covers;
- allowed actions (discover metadata, view, listen, download, contribute, administer);
- whether it includes descendants or a named branch;
- start, expiry and revocation;
- legal/consent basis and audit reference.

The system must evaluate both the archive owner's instructions and the rights of each contributor or identifiable living person. A family administrator cannot override a contributor's restriction. Guardian authority is not equivalent to executor authority, ownership or beneficiary status.

## 7. Continuity and posthumous release

- Member records and periodically reviews instructions while alive.
- Primary and alternate guardians are separately nominated and verified.
- Beneficiaries receive only named collections and permitted actions.
- Death notification opens a restricted case; it does not unlock content.
- Official evidence and requester authority are independently checked.
- Guardian, beneficiary, executor and Master's representative are distinct roles.
- Credible dispute, conflicting instructions or suspected fraud pauses release and invokes human/legal review.
- Use dual approval for sensitive posthumous release.
- Scheduled messages follow their own recipient and trigger instructions; they do not unlock the full archive.
- AI remains disabled unless separate prior consent is verified for the exact sources, audience, purpose and duration.
- Stop future recurring member collections after verified death in line with the contract and mandate rules. Never debit family or estate without a new valid mandate.
- A family member who voluntarily continues preservation enters a new agreement and payment mandate.
- Provide a funded preservation term, export window and deletion schedule. Do not imply indefinite storage.

## 8. AI and authenticity standard

AI may assist search, transcription, translation, indexing and summarisation only after data-protection and security review.

For any AI-assisted output:
- label it visibly as generated or AI-assisted;
- cite or link to source recordings/stories where practical;
- keep it separate from the original;
- retain model/version and generation provenance;
- never claim to be the actual person;
- never invent memories, beliefs, family relationships, advice, promises or opinions;
- say when the archive contains no supported answer;
- prohibit professional advice or consequential decisions in the person's name;
- provide suspension, complaint and takedown routes.

A synthetic voice is not a substitute for the real recording. Prefer the original voice wherever the member has authorised it.

## 9. Customer value and commercial integrity

LEGACY VOICE is not sold through public Personal/Family membership tiers. Each confidential family engagement is individually scoped and governed by a written agreement. Essential privacy controls, consent management and practical export are core trust requirements, not premium add-ons. Optional professional services (editing, digitisation, interviews, transcription, translation and print coordination) are separately scoped and quoted.

Potential separately priced services:
- professionally edited family heritage books;
- audio editions using original recordings;
- photo, letter, cassette and document digitisation;
- assisted elder interviews;
- transcription, translation and editorial services;
- family reunion capture packages.

Price and storage allowances must follow measured cost-to-serve. A family should see exactly what is included, how long preservation lasts and how to export before paying.

## 10. Engineering delivery sequence

### Phase A — Product and trust foundation
- Confirm IZAKHONO-owned infrastructure options first and preserve reversible hosting fallbacks.
- Establish a dedicated, isolated LEGACY VOICE data environment; do not use the shared IZAKHONO WebStart project.
- Approve data classification, threat model, privacy impact assessment, retention schedule and incident plan.
- Obtain South African legal review for estates, privacy, copyright, voice/likeness, minors, consumer terms and cross-border processing.

### Phase B — Adult-only private pilot foundation
- Invitation-only adult account activation, verified authentication, recovery and account deletion; no public registration.
- Implement the approved adult-pilot API, tenant isolation, RLS, audit and contributor-level permissions before enabling any content workflow.
- Private media storage, upload validation, encryption, checksums and malware scanning.
- Story editor, original recording capture, metadata, transcript/derivative provenance.
- Member export, deletion, retention and backup restore.

### Phase C — Controlled adult family collaboration
- Family spaces, verified adult invitations and adult contributor accounts only.
- Flexible tree and relationship records.
- Story-to-person, branch, event and place links.
- Collection-level access grants and revocation.
- Contributor correction/removal and dispute process.

### Phase D — Later generational experience (separate approval required)
- Adult-authorised family heritage browsing and accessible family timeline.
- No child accounts or child access in the initial adult pilot; any later child experience requires a separate safeguarding, privacy and legal review.
- Original voice playback and context-rich photographs.
- Traditions and knowledge library.
- Child/guardian-managed access remains excluded until a separate product, safeguarding and legal approval.
- Heritage book and audiobook production workflow.

### Phase E — Later continuity and messages (not in initial pilot)
- Member continuity instructions and guardian nomination only after separate legal and security design approval.
- Future message scheduling with recipient/trigger checks.
- Posthumous verification, release, scheduled future delivery and continuity funding remain excluded until separately approved and independently tested.

### Phase F — Optional AI (separate future programme; disabled)
- No AI conversations, AI archive search, transcription/translation processing, posthumous persona or voice/likeness generation in the initial adult pilot.
- Any future AI capability requires separate owner approval, purpose-specific consent, legal review, source-grounding, red-team evaluation and independent security/safety approval.

## 11. Release acceptance tests

1. A member can create, edit, export and delete their own stories without family access being granted.
2. A family contributor can control their own contribution and revoke sharing where legally and technically appropriate.
3. A family tree can represent blended, adoptive, chosen and guardian relationships without assuming legal status.
4. An unverified relationship is visibly marked and cannot be used as proof of entitlement.
5. A grandchild sees only authorised collections; a great-grandchild receives no access solely by inferred lineage.
6. A minor sees only guardian-approved, age-appropriate material.
7. An original recording remains distinguishable from every transcript, translation, edit and AI derivative.
8. Access revocation invalidates future requests and signed media URLs within the defined security window.
9. No death notification alone can unlock content or trigger AI.
10. A guardian cannot act as executor or owner unless separately verified under applicable authority.
11. A disputed death claim freezes sensitive release and routes to human/legal review.
12. Future messages cannot be triggered by mere inactivity or unverified death.
13. AI cannot activate without separate valid prior consent and approved scope.
14. A service-closure exercise proves that members can export their archive.
15. Backup restoration, retention expiry and deletion are tested and audited.
16. Any future billing change or family continuation requires a new valid agreement and mandate; no payment mandate transfers automatically to another family member.

## 12. Current implementation status

The member studio has been expanded with static concept views for family heritage, future-generation messages and continuity instructions. The pages are illustrative UI only.

Not yet implemented or operational:
- accounts, authentication or family invitations;
- real family tree or contributor database;
- microphone/camera capture or media uploads;
- secure archive, storage, export or deletion;
- actual message scheduling/delivery;
- guardian verification or posthumous release;
- payments, debit orders or I-Pay integration;
- AI archive conversations or voice/likeness recreation.

The existing SQL and security documents remain drafts. A dedicated LEGACY VOICE backend project has not been approved or created. The initial scope is a synthetic-data, adult-only invitation pilot. Child access, AI, scheduled messages and posthumous release are excluded. No real member/family data should be entered. No feature should be marketed as live until its engineering, legal, security and operational gates pass.

## 13. Definition of excellence

LEGACY VOICE is excellent when a person of any age can contribute comfortably, a family can understand and control every permission, descendants can discover authentic stories with context, originals remain exportable, and continuity promises are funded and technically credible. The platform must preserve human truth—not manufacture a version of someone for future generations.
