# LEGACY VOICE — International Quality, Trust & Product Standard

**Classification:** INTERNAL PRODUCT / ENGINEERING STANDARD  
**Status:** Target standard and acceptance framework; not evidence of certification, completed controls or operational capability.  
**Brand:** LEGACY VOICE  
**Tagline:** Your life. Your voice. Your story.  
**Generational promise:** Our generations. Our stories. Our legacy.

## 1. International product ambition

LEGACY VOICE is to be an internationally competitive, premium, private family heritage and digital legacy platform. It must serve people across generations, languages, cultures and family structures while keeping each family's environment private and controlled.

It combines:
- living-user story, voice, video, photograph, document and knowledge capture;
- private family heritage, family branches and generational timelines;
- authorised messages and time capsules for named recipients or defined milestones;
- descendant discovery under member-defined permissions;
- continuity instructions and limited guardianship;
- optional, consent-based, source-grounded AI heritage assistance;
- private Heritage Books, audio editions and professional heritage services.

This is a life-celebrating human connection and heritage technology brand. It is not a funeral, cemetery, memorial or death-care service. Visual identity must remain bright, welcoming and contemporary for adults approximately 25–75: human-centred voice and connection, warm ivory, forest green, champagne gold and brushed silver/platinum accents. Do not use infinity/eternity symbols or funeral/religious visual clichés.

The product is private and invitation-only. International scale means the ability to serve authorised families in multiple jurisdictions—not public profiles, public family trees, open registration or public archives.

## 2. Competitive experience standard

### 2.1 A useful first session
- Guide a new member through one meaningful first story instead of presenting an empty archive.
- Offer voice, video, writing and photograph capture with clear progress and save-state feedback.
- Provide optional prompts that are culturally respectful and never pressure disclosure.
- Make recording, pause, review, retake, save, permission and delete actions obvious.
- Preserve the original recording; edits and transcripts are separate derivatives.
- Explain privacy at the moment a member chooses to share, not only in lengthy terms.

### 2.2 A coherent generational experience
- Family heritage tree with flexible biological, adoptive, blended, chosen and guardian relationships.
- Timeline, family branches, people, places, events, traditions, languages and knowledge collections.
- Context around photographs and recordings: who contributed, who is depicted, when, where, language and uncertainty.
- Grandchildren and great-grandchildren discover only material expressly authorised for them.
- Heritage Books and audio editions preserve source attribution and distinguish editorial work from original testimony.

### 2.3 International accessibility
- Target WCAG 2.2 AA as the design and test baseline.
- Keyboard and screen-reader support, visible focus, sufficient contrast, scalable text, captions and transcripts.
- Do not rely on colour, sound or motion alone to communicate status.
- Responsive mobile-first experience, low-bandwidth mode, resumable uploads and graceful failure.
- Plain-language interface, clear consent, and culturally neutral relationship labels.
- Internationalisation architecture from the beginning: locale-aware dates, time zones, number/currency formats, Unicode names, right-to-left readiness and translation workflow.
- Never machine-translate sensitive family content without the member's knowledge and permission.

## 3. Privacy and jurisdiction readiness

Build privacy by design and by default. Maintain a jurisdiction register and do not accept families in a country until its legal, payment, data-transfer and support requirements are reviewed.

The legal and compliance programme must assess, as applicable:
- South Africa: POPIA, PAIA, Consumer Protection Act, electronic communications and marketing requirements, copyright, performers' rights, estates and child protection.
- European Economic Area: GDPR, relevant national implementations, cross-border transfer mechanisms, ePrivacy/cookie requirements and applicable AI regulation.
- United Kingdom: UK GDPR, Data Protection Act and PECR.
- United States: applicable state privacy laws, consumer protection, biometric/voice rules and child privacy requirements such as COPPA where relevant.
- Other markets: local privacy, consumer, biometric, copyright, estate, AI, tax and data-localisation obligations.

This list is a legal review map, not a claim that LEGACY VOICE is compliant in every jurisdiction. Obtain qualified local advice before serving each market. Identify the contracting entity, controller/processor roles, subprocessors, storage locations, retention, transfer mechanism, governing law and complaint route in each family agreement.

Minimum privacy practices:
- Collect only information required for the chosen feature.
- Use separate, specific consent for voice/likeness, identifiable third parties, AI processing, posthumous use and cross-border professional services where required.
- Make consent versioned, timestamped, understandable, withdrawable where legally and technically possible, and linked to the exact purpose and assets.
- No advertising trackers, behavioural ad profiles, data brokerage or sale of family data.
- No use of private family content to train general-purpose models.
- No sponsor, insurer, employer or partner access to archive content by default.
- Clear access, correction, export, restriction, deletion and complaint processes.
- No dark patterns, preselected sensitive consent or bundled AI consent.

## 4. Security architecture baseline

The UI is never the security boundary. All authorisation must be enforced server-side and fail closed.

### Identity and account protection
- Mature authentication provider or securely maintained identity service.
- Verified email; strong recovery; passkeys/WebAuthn support; MFA for privileged users and family administrators.
- Step-up authentication for exports, consent changes, guardian changes, account recovery and posthumous instructions.
- Rate limits, bot controls, session revocation and suspicious-login alerts.
- No shared accounts or shared family passwords.

### Tenant and permission isolation
- Dedicated LEGACY VOICE data environment, separate from IZAKHONO WebStart and all unrelated ventures.
- Every family environment has an immutable tenant identifier.
- Database row-level security and server-side authorisation are both required; test direct API access, not only UI behaviour.
- Deny by default. Grant only the precise person, resource, action, scope and time window authorised.
- Individual contributors retain controls over their own private contributions.
- Family administrators cannot override private contributor permissions.
- No cross-family search, analytics, cache leakage, object enumeration or support access.
- Staff access to content is exceptional, time-limited, purpose-limited, approved and audited.

### Media and cryptography
- Private object storage only; no public buckets or permanent public media URLs.
- Encryption in transit and at rest; managed key service and documented key rotation.
- Evaluate envelope encryption and per-tenant or per-sensitivity key separation.
- Malware scanning, MIME/type validation, file-size limits, safe transcoding and checksum verification.
- Short-lived signed media URLs minted only after fresh server-side authorisation; revocation and expiry behaviour tested.
- Originals immutable after ingest; edits, transcripts, translations and AI outputs stored as linked derivatives with provenance.
- Secrets never committed to source control or exposed to browsers.

### Operations and resilience
- Separate production, staging and development environments with synthetic test data.
- Encrypted backups, immutable/offline recovery copy where supported, documented restore runbooks and scheduled restore tests.
- Define and contract realistic recovery point (RPO) and recovery time (RTO) objectives before promising service levels.
- Centralised security logs, alerting, incident response, vulnerability management and dependency patching.
- Independent penetration test before real family onboarding and after material security changes.
- Document vendor/subprocessor inventory, data flows, access, retention and exit plans.
- Maintain a tested export and service-closure process.

## 5. Data governance and authenticity

Keep distinct records for:
- account identity;
- family space and family relationships;
- each person represented in the family tree;
- storyteller, uploader, photographer, editor and subject roles;
- original stories and media;
- derivative transcripts, translations, edits, summaries and AI outputs;
- purpose-specific consent and withdrawal;
- access grants and invitation history;
- guardian nominations and verification;
- continuity instructions and revisions;
- scheduled messages and delivery outcomes;
- posthumous verification and release cases;
- exports, retention, deletion and audit events.

A family tree is a storytelling structure, not proof of identity, parentage, inheritance or legal authority. Unverified information must be labelled as such. Preserve source attribution, dates, language and uncertainty. Never silently rewrite original testimony.

## 6. Responsible AI and digital representation

AI is optional and off by default for sensitive uses.

Allowed development order:
1. Search and organisation over content the member is authorised to access.
2. Transcription and translation with clear labels and member review.
3. Source-grounded question answering over explicitly approved collections.
4. Posthumous conversational representation only after separate, explicit, informed, purpose-specific consent, legal review, independent safety evaluation and release approval.
5. Voice/likeness generation only as a separate exceptional capability after the highest consent, rights, security and misuse review.

Every generated answer must:
- identify itself as AI, never impersonate the person;
- use only approved source material and show source references where practical;
- distinguish direct quotations from summaries and inference;
- say when no supported answer exists;
- never invent memories, opinions, promises, relationships, beliefs or consent;
- never issue medical, legal, financial or other professional advice in the person's name;
- provide report, correction, suspension and takedown routes;
- respect member-selected audience, duration, purpose and prohibited uses.

Family members cannot activate a deceased person's synthetic voice or likeness without verifiable prior authorisation and legal review. No general model training on family content.

## 7. Children and vulnerable users

- No direct child accounts or AI conversations in the initial release.
- Descendant profiles are guardian-managed and age-appropriate.
- No open messaging with unknown adults.
- No sensitive family-history exposure by default.
- Verify guardian authority and scope; record expiry and revocation.
- Apply child-specific privacy, safeguarding, age assurance and local legal review before enabling any minor-facing interaction.
- Provide accessible assisted workflows for older adults and people with disabilities without weakening account security.

## 8. International language, culture and media

- Support Unicode names, diacritics and non-Latin scripts throughout identity, search, export and print workflows.
- Separate content language, interface language, transcription language and translation language.
- Preserve original-language recordings and text; translations never replace originals.
- Allow culturally specific relationship terms and family structures without imposing a single Western family model.
- Respect local naming conventions, calendars, time zones and date ambiguity.
- Offer captions, transcripts and audio controls; provide explicit consent before transcription or translation of sensitive content.
- Design export formats that remain usable outside the platform: original media plus documented metadata and common open formats.

## 9. Preservation and commercial integrity

- Each family contract specifies included preservation term, storage allowance, backup/restore scope, export window, retention and deletion.
- No “forever”, “lifetime” or 100-year promise without a funded reserve, continuity operator, tested recovery and legal commitment.
- Members can export original media and metadata in practical, documented formats.
- Cancellation does not immediately destroy content or trap it behind a paywall; contractually defined export and retention windows apply.
- A family continuing preservation after a member's death signs a new agreement and payment mandate.
- Recurring bank debit orders, preferably DebiCheck where available and appropriate, are the intended long-term payment direction; card payments remain a separate rail. Payment collection is not operational.
- No public price list or public self-service checkout. Commercial proposals remain confidential and family-specific.

## 10. Independent assurance targets

These are target milestones, not current certifications:
- Establish an information security management system aligned to ISO/IEC 27001.
- Build controls and evidence suitable for a future independent SOC 2 Type II examination if commercially justified.
- Use OWASP ASVS and API Security Top 10 as application security verification references.
- Use OWASP MASVS if native mobile apps are introduced.
- Use WCAG 2.2 AA for accessibility acceptance.
- Conduct privacy impact assessments and vendor risk reviews.
- Commission independent penetration tests and remediate critical/high findings before onboarding.
- Maintain incident, breach notification, business continuity and disaster recovery exercises.
- Never display ISO, SOC 2, GDPR-certified or other assurance badges unless independently earned and current.

## 11. International release stages

### Stage 0 — Protected prototype
- Keep preview private and noindexed.
- Use synthetic data only.
- Maintain deployment SSO as an owner/developer gate, not as member authentication.
- Remove public pricing and public signup.
- Complete owned-infrastructure assessment before selecting hosting.

### Stage 1 — Secure foundation
- Provision a dedicated LEGACY VOICE backend only after owner approval and organisation selection.
- Complete data map, threat model, privacy impact assessment, jurisdiction register and legal review.
- Implement identity, tenant isolation, permission engine, private media, audit and recovery.
- Independent security review before real data.

### Stage 2 — Controlled adult-family pilot
- Invite a small number of adult families under signed agreements.
- No minors, posthumous AI or synthetic voice/likeness in this stage.
- Test recording, family collaboration, permission changes, export, deletion, backup restore and incident handling.
- Record defects and obtain family feedback before expansion.

### Stage 3 — International readiness
- Complete country-by-country legal and data-transfer review.
- Validate regional hosting/data-residency choices and payment methods.
- Localise interface, support, consent and contracts.
- Test time zones, currencies, languages, exports and regional recovery.

### Stage 4 — Advanced generational features
- Introduce guardian-managed descendants only after child-safety approval.
- Add scheduled messages only after identity, recipient and trigger verification.
- Add posthumous continuity only after legal, verification, dispute and dual-approval workflows pass.
- Add source-grounded AI only after consent and independent evaluation.
- Treat synthetic voice/likeness as a separately gated capability.

## 12. International acceptance checklist

A release cannot pass unless:
- [ ] No unauthenticated route exposes family/member information.
- [ ] Tenant isolation passes direct API and adversarial tests.
- [ ] Permissions are deny-by-default and server-enforced.
- [ ] Private media cannot be accessed through guessed or expired URLs.
- [ ] Revocation blocks subsequent access within a defined tested interval.
- [ ] MFA/step-up controls protect privileged and sensitive actions.
- [ ] Consent is specific, versioned, auditable and withdrawable as appropriate.
- [ ] Original content is distinguishable from all derivatives.
- [ ] Export, deletion, retention and backup restoration are demonstrated.
- [ ] Incident response and service-closure plans are exercised.
- [ ] WCAG 2.2 AA target has been tested with assistive technology.
- [ ] Legal review is complete for each country in which families are accepted.
- [ ] No unearned certification or unsupported preservation claim appears in product or marketing.
- [ ] AI remains disabled unless its separate consent, provenance and safety gates pass.
- [ ] No public pricing, signup, family profiles or public archive exists.

## 13. Current status and owner constraints

As of this document:
- The member studio is a static prototype, not a live member service.
- No real family authentication, invitations, media capture, uploads, archive storage, exports or deletion are operational.
- No dedicated LEGACY VOICE Supabase project has been approved or created.
- Do not use the shared IZAKHONO WebStart database.
- No member data may be entered into the prototype.
- Vercel deployment SSO is an owner/developer gate only, not final family authentication.
- No payment collection, debit-order mandate, I-Pay integration or posthumous release is operational.
- NODE01 is software/runtime infrastructure, not a physical laptop. Check IZAKHONO-owned infrastructure first before any hosting or deployment decision.
- Do not merge, deploy, onboard families or describe the platform as live until the relevant release gates have been verified.

**Definition of international competitiveness:** a family anywhere in an approved jurisdiction can confidently preserve authentic stories, understand every permission, control who receives access, export their archive, and trust that the platform will not manufacture, expose or exploit their family's history.
