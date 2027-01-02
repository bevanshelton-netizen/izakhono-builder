# IZAKHONO DYNASTY — Architecture and continuity data model

## Architecture principle

DYNASTY is a family continuity operating system, not a financial ledger. It should sit alongside the family's existing accounting, investment, legal, fiduciary and banking systems. It records the relationships, responsibilities, knowledge and decisions required to preserve institutional continuity.

The production design must use IZAKHONO-owned infrastructure and FORTRESS controls. The current public demonstration is static and synthetic. This document is a target architecture, not evidence that these controls are deployed.

## Core graph objects

| Object | Purpose | Example fields |
|---|---|---|
| Family tenant | Root security boundary | tenant_id, family_label, jurisdiction, status |
| Person | A family member, executive or authorised professional | person_id, display_name, relationship_type, status |
| Role | A defined family or institutional role | role_id, title, scope, term, appointing_authority |
| Responsibility | A task or duty someone must perform | responsibility_id, owner_role, cadence, criticality |
| Entity | A business, trust, foundation, property-holding or other structure | entity_id, entity_type, legal_name, jurisdiction, status |
| Knowledge item | Institutional knowledge, procedure or history | knowledge_id, title, owner_role, review_date, sensitivity |
| Decision | A recorded decision and its rationale | decision_id, subject, date, status, rationale_ref |
| Commitment | An obligation, promise or recurring action | commitment_id, description, due_date, responsible_role |
| Adviser | A professional or service-provider relationship | adviser_id, firm, discipline, mandate_ref, status |
| Evidence record | A source document or verified reference | evidence_id, source_type, version, checksum, access_class |
| Handover | A transition from one responsible person/role to another | handover_id, from_role, to_role, status, accepted_at |
| Rehearsal | A human-led continuity scenario | rehearsal_id, scenario, participants, actions, outcome |

## Relationship vocabulary

Use explicit typed edges rather than opaque free-text links:

- MEMBER_OF: person to family tenant.
- HOLDS_ROLE: person to role.
- RESPONSIBLE_FOR: role to responsibility or process.
- RELATES_TO: entity to entity, where the legal nature is separately evidenced.
- HAS_INTEREST_IN: family or entity to an asset record; never treat this as proof of legal ownership.
- DEPENDS_ON: process, responsibility or knowledge item to another node.
- DOCUMENTED_BY: a claim or decision to its evidence record.
- DECIDED_BY: decision to authorised role/person.
- DELEGATED_TO: responsibility to an approved delegate, with effective dates.
- SUCCESSION_CANDIDATE: role to a proposed successor, not an appointment.
- HANDED_OVER_TO: role/process to an accepted successor.
- ADVISED_BY: entity, family or decision to a professional adviser.

All ownership, authority and legal claims must be labelled by source, verification status, effective date and responsible professional. A relationship in DYNASTY is not itself a legal determination.

## Continuity Graph views

1. **Family institution view:** people, family council, entities and governance roles.
2. **Responsibility view:** critical processes, owners, deputies, review cadence and dependencies.
3. **Knowledge view:** procedures, institutional history, source records and review status.
4. **Decision lineage view:** decisions, rationale, approver, evidence and follow-up commitments.
5. **Adviser coordination view:** mandate, scope, responsible family role, contact route and review date.
6. **Transition view:** successor readiness, handover status and missing evidence.

## Stewardship Rehearsal engine

A rehearsal is a facilitated scenario, not an automated legal event. It should:

1. Select a scenario (e.g. principal unavailable for 30 days, key administrator leaves, adviser relationship changes).
2. Identify processes and decisions that depend on the affected role.
3. Show the current authorised delegate and the evidence supporting that authority.
4. Highlight missing, stale or inaccessible knowledge.
5. Ask participants to confirm what can be actioned and what requires a lawyer, trustee, director, fiduciary or other professional.
6. Create a human-approved action register with an owner and due date.
7. Record completion evidence and repeat the rehearsal.

Never infer incapacity, declare a successor, release a confidential record, execute a transfer or alter a legal mandate automatically.

## FORTRESS security requirements

- Derive tenant identity only from verified server-side authentication.
- Enforce tenant isolation at API, database and object-storage layers.
- Apply least-privilege role and attribute checks to every graph edge and evidence object.
- Use MFA for privileged and sensitive access.
- Encrypt transport and stored data; document key custody, rotation, recovery and separation of duties.
- Keep immutable, tamper-evident audit events for reads, exports, changes, grants, revocations and administrative access.
- Require step-up authentication and explicit approval for sensitive exports or permission changes.
- Support data export, correction, deletion and retention according to law and contract.
- Test backup restoration, tenant isolation and incident response independently.
- Do not place confidential records in logs, telemetry, prompts or support tickets.

## Evidence-grounded AI requirements

AI is disabled for customer records until all security gates pass. When enabled:

- Retrieve only records the authenticated principal is authorised to access.
- Enforce access controls before retrieval, not merely in the generated answer.
- Cite each material statement to a record identifier, version and date.
- Distinguish facts, family assertions, professional advice and model-generated suggestions.
- Say "not found" when evidence is absent or contradictory.
- Never train general models on family data.
- Never execute legal, financial, fiduciary or succession actions.
- Require human review and approval for every consequential action.
- Preserve the audit trail of the question, retrieved sources, answer and approval.

## Delivery phases

- **Phase 0 — Market proof:** synthetic demonstration, buyer interviews, paid discovery engagements.
- **Phase 1 — Secure foundation:** tenant model, identity, MFA, FORTRESS policy, audit and recovery.
- **Phase 2 — Continuity Graph:** family roles, responsibilities, entities, knowledge, decisions and evidence.
- **Phase 3 — Stewardship Rehearsal:** scenario templates, dependency analysis and action register.
- **Phase 4 — Controlled vault:** document ingestion, classification, retention and permission-aware sharing.
- **Phase 5 — Evidence-grounded assistant:** access-aware retrieval, citations, ambiguity checks and human approval.

No phase may skip its security, legal, operational and customer-acceptance gates.
