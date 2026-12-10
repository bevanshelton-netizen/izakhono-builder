# LEGACY VOICE — Continuity & Posthumous Guardianship

Status: product and legal-design specification only. Not legal advice. Not implemented. No posthumous activation is currently operational.

## 1. Purpose and philosophy

LEGACY VOICE celebrates life, relationships, identity, memories and connection across generations. Posthumous continuity is a member-directed archive and access service, not a funeral product, will-writing service, estate administration service or automatic transfer of account ownership.

**Core rule: the member decides while alive what may happen after death.** A relative, guardian, broker, insurer or executor does not receive unrestricted access merely because the member has died or because they pay for a family plan.

## 2. Three member-selected continuity levels

### Level 1 — Preserve & Remember
- Preserve the member's selected archive according to their chosen retention plan.
- Allow named beneficiaries to view or download only collections expressly designated for them.
- Deliver only messages explicitly scheduled and authorised by the member.
- Provide access to original recordings, photos and stories, with provenance metadata.
- Do not expose private/unshared content by default.

### Level 2 — Family Heritage & Guardianship
- A nominated guardian can administer access within the member's documented instructions.
- Guardian actions are limited to invitations, access requests, archive organisation, export requests and preservation administration.
- Guardians cannot rewrite the member's words, change the member's consent to AI, or access excluded/private collections.
- Guardianship is not inheritance, executorship or ownership transfer.
- If no guardian is available, use the documented alternate guardian or a restricted support process.

### Level 3 — Digital Legacy Conversations (separate opt-in)
- Must require a distinct, explicit, informed consent made by the member while alive.
- Must include a separate posthumous permission, permitted audiences, duration, source scope and prohibited uses.
- No AI persona or voice/likeness recreation is activated by default.
- AI must be labelled as AI on every interaction and must never claim to be the actual person.
- Answers must be grounded in approved member material, with source references where practical.
- If there is no supported answer, AI must say the archive does not contain an answer.
- Never invent memories, private facts, consent, endorsements, legal/financial/medical instructions, promises or opinions.
- No new voice/likeness generation, public distribution, advertising, political persuasion or commercial endorsement unless a separate lawful, specific authorisation and rights review permits it.
- Family members cannot create or activate a deceased person's AI likeness from recordings without verifiable prior authorisation and legal review.
- Provide an immediate suspend/takedown route for credible misuse or disputes.

## 3. Continuity Instructions — member dashboard

Create a dedicated My Continuity Instructions area with:
- Selected continuity level.
- Named primary and alternate guardian.
- Named beneficiaries and their specific collection permissions.
- Message delivery instructions and milestone dates.
- Private/excluded collections.
- Retention duration and export/deletion instructions.
- AI permission toggle off by default, with separate purpose-specific consent if enabled.
- Allowed AI source collections, audiences, duration and prohibited uses.
- Instructions if a guardian dies, cannot be contacted or disputes arise.
- Emergency contact details.
- Last reviewed date and next review reminder.

Instructions must be versioned, timestamped, securely authenticated and exportable. Require periodic review and re-confirmation after material policy changes. A member can change or withdraw permissions while alive, subject to documented legal/technical limits.

## 4. Death notification and verification workflow

Never unlock an archive based solely on an email, phone call, social-media post, broker notification or a single unverified document.

1. Receive a death notification and create a restricted case.
2. Immediately freeze new AI generation, new scheduled deliveries and sensitive access changes while the claim is checked. Preserve data; do not delete it.
3. Request a certified death certificate or other legally acceptable official evidence, plus identity and authority documents for the requester.
4. Independently verify authenticity through an approved process and record reviewer, evidence type, time and decision. Do not contact an insurer/broker as the sole source of proof.
5. Determine whether requester is the named guardian, beneficiary, executor/Master's representative or another person authorised under the member's instructions and applicable law. These roles are not interchangeable.
6. Notify nominated contacts where appropriate, allowing for safety, abuse and confidentiality risks.
7. Apply a proposed 30-day dispute/objection period for non-urgent access, unless a lawyer-approved process determines a different period. During this period keep sensitive content locked and preserve it.
8. If there is a credible dispute, conflicting instructions, suspected fraud or court process, suspend release and refer to legal review.
9. After approval, release only the permitted collections and capabilities, with time-limited access and full audit logging.
10. Keep a human appeal and correction process.

The 30-day period is a proposed operational safeguard, not a statutory waiting period. Local counsel must validate the workflow and exceptions.

## 5. Distinguish roles and authority

- Guardian: administers only the continuity functions expressly delegated by the member.
- Beneficiary: receives access to specified content, not ownership of the entire account.
- Executor / Master's representative: has estate-administration authority as confirmed by the Master, within applicable law; this does not automatically grant access to all personal account content.
- Family contributor: controls their own contributions and living-person data rights.
- Insurer / broker / employer sponsor: no access to archive content or death verification authority solely because they sponsored a membership.
- LEGACY VOICE support: verifies evidence and applies policy; support staff cannot override consent or grant unrestricted access.

Continuity access is not a will, inheritance instrument, transfer of intellectual property, power of attorney, or substitute for estate planning. Provide a downloadable summary for the member to discuss with their attorney and include consistent provisions in their will where appropriate.

## 6. South African legal and privacy design review

Before launch, obtain South African legal advice covering:
- Administration of Estates Act 66 of 1965, executor and Master's representative authority.
- Wills Act and whether the member's instructions could be confused with a testamentary disposition.
- Copyright and ownership/licensing of recordings, photographs, written works and family contributions.
- Performers' Protection Act and contractual/personality-rights issues for voice and likeness.
- POPIA protection of living family members and contributors, including biometric information and voice data where applicable.
- PAIA and confidentiality implications for records relating to deceased persons.
- Consumer Protection Act, subscription renewals, cancellation and posthumous billing.
- Cross-border storage, transfer, jurisdiction and dispute handling.
- Child and minor beneficiary protections.
- Insurance distribution boundaries; insurers and brokers must not be given access to member stories or used as death verification authorities without a lawful, necessary and disclosed basis.

South African legal analysis should not assume that POPIA ceases to matter for an archive merely because its owner has died: the archive may contain personal information about living relatives, contributors and other identifiable people. Confidentiality, contractual duties, copyright and other legal obligations may also remain relevant.

## 7. Subscription, payment and preservation after death

- On verified death, stop future recurring membership collections in accordance with the contract and payment mandate rules; do not continue debiting a deceased member's bank account.
- Do not automatically charge a family member or estate.
- A named sponsor or family member may voluntarily take over a continuity/preservation plan under a new agreement and payment mandate.
- Offer a clearly priced, prepaid preservation period or sponsor-funded continuity plan. Do not promise indefinite storage without funded reserves and a tested continuity plan.
- Publish the included preservation period, renewal options, export window and deletion schedule.
- Maintain a continuity reserve and tested backup/restore plan before marketing long-term preservation.
- If the service closes, provide notice and a practical archive export path before deletion, subject to lawful retention requirements.

## 8. Security and audit requirements

- Strong authentication for member, guardian and beneficiary access.
- Separate roles and least-privilege access.
- Encryption in transit and at rest; tightly controlled key management.
- No public buckets or permanent public links.
- Short-lived signed media links after server-side authorisation.
- Immutable audit trail for verification, access, exports, consent changes, AI generation, suspensions and deletion.
- Dual human approval for sensitive posthumous release and AI activation.
- Abuse reporting, emergency suspension, incident response and restoration tests.
- No staff browsing of personal content except narrowly authorised support with logged access.

## 9. Acceptance tests before launch

1. No access is granted from an unverified death claim.
2. Death verification does not automatically make the requester an executor or guardian.
3. A guardian sees only the collections and actions permitted by the member.
4. Excluded/private collections remain inaccessible.
5. AI stays off unless the member's separate, valid posthumous consent is verified.
6. AI never presents generated output as an authentic recording.
7. Unsupported questions receive a no-answer response.
8. Disputed claims freeze sensitive release and AI activity.
9. Verified death stops future member debit-order collections; no family or estate is charged without a new valid mandate.
10. Members and authorised recipients can export permitted original files.
11. Living family contributors retain control over their own contributions and privacy.
12. Backup restore, retention expiry, deletion and service-closure export are tested.
13. All sensitive actions are audited and independently reviewable.

## 10. Release gates

This is a design specification only. No posthumous access, death verification, guardian release, AI recreation or recurring billing is currently implemented. Do not advertise these capabilities as available until:
- South African legal review is signed off;
- member consent and continuity workflows are implemented;
- evidence verification and human review are operational;
- secure storage, audit and export have passed testing;
- posthumous billing and continuity funding are contractually and technically defined;
- independent security testing is completed.
