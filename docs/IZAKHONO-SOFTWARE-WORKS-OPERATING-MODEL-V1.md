# IZAKHONO SOFTWARE WORKS — Operating Model v1

**Status:** Proposed operating model; review and implementation required.
**Owner:** IZAKHONO
**Parent platform:** IZAKHONO ONE
**Engineering foundation:** IZAKHONO BUILDER, IZAKHONO CODE, IZAKHONO CI, HOST, NODE01 / Runtime Fabric and FORTRESS.
**Purpose:** Establish an owned, repeatable, AI-native product engineering capability from idea through verified release and ongoing operation.

## 1. Executive decision

IZAKHONO SOFTWARE WORKS is the software product engineering division of IZAKHONO. It absorbs the useful service disciplines demonstrated by high-performing software agencies—product discovery, strategy, UX/UI, custom software engineering, AI integration, quality assurance, release engineering and product support—and improves them through reusable owned infrastructure, controlled AI assistance, evidence-led delivery and portfolio-wide components.

This is an internal operating capability and service line, not a competing platform or a second deployment engine. It must compose existing IZAKHONO systems rather than duplicate them.

The objective is to make IZAKHONO capable of repeatedly taking an approved idea to a secure, tested, documented, supportable and commercially usable software product. External engineering firms may be engaged for specialist capacity, but they do not become the system of record or acquire ownership of IZAKHONO intellectual property by default.

## 2. Non-negotiable ownership and architecture rules

1. IZAKHONO owns canonical source, product specifications, design assets, architecture decisions, build definitions, test evidence, release records and customer relationships.
2. IZAKHONO CODE is the canonical source and repository layer. GitHub may be used as an optional mirror, collaboration surface or import/export path; it is not the authoritative source of truth.
3. IZAKHONO BUILDER is the native application planning, scaffolding, validation and packaging capability. Do not introduce a second builder or depend on a paid external builder as the core.
4. NODE01 IS SOFTWARE: it is a logical software identity/control-plane concept, not a physical server, workstation, VM or hosting machine. Actual execution substrates are separately identified, owned/authorized, replaceable resources.
5. FORTRESS is the security, identity, policy, authorization and audit authority. Agents, workflows and developers cannot self-approve privileged actions.
6. IZAKHONO HOST is the owned-first hosting and customer-service runtime. Build, deploy and operate through its established contracts and gates.
7. IZAKHONO COMMAND CENTRE is the owner/operator oversight surface. It must consume authoritative service state and must not become a parallel deployment engine.
8. Existing approved payment policy remains in force: iKhokha is the only external payment gateway for IZAKHONO platform flows. Do not reintroduce Stripe, PayFast or another provider without a new explicit owner decision.
9. Prefer owned infrastructure first. External capacity is permitted where necessary, but must be documented, replaceable and reversible.
10. No production, public-live, secure, resilient or complete status is claimed without current evidence for that exact capability.

## 3. Service catalogue

### 3.1 Product discovery and strategy
- Capture the business problem, target users, desired outcomes and constraints.
- Distinguish user needs from proposed features.
- Define MVP, non-goals, risks, assumptions and measurable acceptance criteria.
- Assess build-versus-buy, technical feasibility, data sensitivity, recurring cost and operating burden.
- Produce a decision-ready product brief and prioritised backlog.

### 3.2 Architecture and technical planning
- Define system context, service boundaries, data ownership and trust boundaries.
- Specify APIs, events, schemas, identity, tenant isolation and integration contracts.
- Select reusable IZAKHONO modules before introducing new dependencies.
- Record architecture decisions, migration paths, failure modes and recovery requirements.
- Produce an implementation plan with dependencies and evidence gates.

### 3.3 Experience and product design
- Research user journeys and accessibility needs.
- Create information architecture, user flows, wireframes and interactive prototypes.
- Establish responsive design systems, tokens and reusable components.
- Validate critical journeys with representative users before expensive implementation.
- Keep design files, source assets and usage rights under IZAKHONO control.

### 3.4 Software engineering
- Build web applications, portals, internal tools, APIs, data services, mobile/PWA experiences and integrations.
- Use typed contracts, secure defaults, code review and modular architecture.
- Reuse common authentication, billing, CRM, forms, messaging, analytics, media, LMS and administration modules where suitable.
- Keep product-specific business logic separate from shared platform services.
- Generate documentation and tests alongside implementation, not as a final afterthought.

### 3.5 AI engineering
- Identify where AI materially improves the product or delivery process.
- Use provider-neutral model adapters and deterministic fallbacks where practical.
- Version prompts, model configuration, tools, evaluations and safety policies.
- Enforce least privilege, tenant isolation, data minimisation and output validation.
- Require human approval for financial actions, production changes, identity/security changes, destructive operations and other consequential decisions.
- Never represent generated output as verified fact until the relevant checks pass.

### 3.6 Quality, security and release engineering
- Apply automated unit, integration, contract, end-to-end, accessibility and regression tests according to risk.
- Run dependency, secret, static-analysis and container/image checks.
- Validate migrations, backup/restore, observability, performance and rollback.
- Produce immutable build artifacts and provenance/evidence records.
- Promote the exact tested artifact; do not rebuild silently between test and release.
- Separate development, CI, staging/acceptance and production.

### 3.7 Product operations and support
- Monitor service health, errors, latency, capacity, cost and customer-impacting incidents.
- Maintain runbooks, support ownership, escalation paths and incident records.
- Release changes progressively where risk warrants; preserve rollback capability.
- Review product usage and customer feedback to guide the next iteration.
- Keep customer data exportable and provide a documented exit path.

## 4. Standard delivery lifecycle

Every project follows one controlled lifecycle:

1. **INTAKE** — capture request, sponsor, business entity, customer, intended users and urgency.
2. **DISCOVERY** — establish problem, scope, feasibility, risks, budget envelope and success measures.
3. **PRODUCT BRIEF** — approve MVP, non-goals, requirements and acceptance criteria.
4. **ARCHITECTURE** — approve boundaries, data classification, dependencies, integration and deployment design.
5. **DESIGN** — validate user journeys, responsive layouts and design system.
6. **PLAN** — create epics, tasks, owners, estimates, dependencies and release milestones.
7. **BUILD** — implement in small, reviewable changes using shared components.
8. **VERIFY** — run tests, security checks, accessibility, performance and business acceptance.
9. **RELEASE CANDIDATE** — freeze exact source revision, artifact digest, migration plan and evidence.
10. **STAGING ACCEPTANCE** — verify realistic workflows, integrations, recovery and operator readiness.
11. **PRODUCTION PROMOTION** — require authorized approval, release gate, rollback plan and immutable evidence.
12. **OPERATE & IMPROVE** — monitor, support, learn and plan the next iteration.

A project may return to an earlier stage when evidence exposes a defect or changed requirement. Stage transitions must be recorded; no workflow may skip a mandatory gate by relabelling a status.

## 5. Roles and AI workforce

The operating model separates accountability from execution.

| Role | Accountability |
|---|---|
| Owner / Product Sponsor | Business priority, funding boundary, product acceptance and reserved approvals |
| Product Lead | Discovery, requirements, roadmap, scope and measurable outcomes |
| Solution Architect | Architecture, service boundaries, data and integration contracts |
| Product Designer | Research, UX, UI, accessibility and design system |
| Engineering Lead | Technical implementation, reviews, maintainability and delivery |
| AI Engineering Agents | Bounded research, drafting, coding assistance, test generation and documentation |
| QA / Security | Independent verification, risk assessment and release evidence |
| Release / Operations | Staging, promotion, monitoring, incident response and rollback |

One person may hold multiple human roles in a small project, but independent verification and reserved owner approvals must not be silently collapsed. AI agents are assistants with versioned identities and scoped capabilities, not autonomous owners. Every consequential agent action is authenticated, authorized by FORTRESS, auditable and attributable.

## 6. Product project record

Each project must have a durable record containing at least:

- project ID, name, owning legal/business entity and accountable sponsor;
- customer/tenant scope and data classification;
- product brief, target users, MVP, non-goals and success measures;
- architecture decisions, diagrams, API/event contracts and dependency register;
- design version and approved design assets;
- canonical repository and immutable source revision;
- task/backlog state, review history and decision log;
- test plans, results, security findings and exceptions;
- release candidate ID, artifact digest, migration plan and rollback plan;
- staging and production acceptance evidence;
- operating owner, runbooks, SLO/health indicators and support route;
- cost envelope, actual recurring costs and third-party dependencies.

Do not store secrets, private keys, raw access tokens or unnecessary personal data in project records.

## 7. Reusable engineering asset library

Create and maintain a governed catalogue of reusable assets, including:
- design tokens, accessible UI components and page patterns;
- identity, authorization and tenant-management integrations;
- API, webhook, event and audit envelopes;
- data access, migration, backup and restore patterns;
- payments and subscription integration using the approved iKhokha-only policy;
- CRM, forms, email, WhatsApp and notification adapters;
- commerce, LMS, media, creator, fleet and analytics modules;
- CI templates, security policies, test fixtures and release workflows;
- deployment profiles, health probes, runbooks and rollback procedures.

Every reusable asset has an owner, version, compatibility contract, tests, security classification, documentation and deprecation policy. Reuse is preferred, not forced: a module is adopted only when its boundary and data/security model fit the product.

## 8. Delivery controls and status vocabulary

Use explicit states:
- `PROPOSED` — request received; not yet approved for delivery.
- `DISCOVERY` — problem and feasibility being assessed.
- `APPROVED` — scope and budget boundary accepted.
- `IN_BUILD` — implementation underway.
- `IN_VERIFICATION` — candidate undergoing required checks.
- `STAGING` — candidate deployed to an identified staging environment.
- `ACCEPTED` — required business and technical acceptance evidence exists.
- `PRODUCTION_APPROVED` — reserved owner approval recorded.
- `DEPLOYED` — exact artifact is running on an identified production runtime.
- `PUBLIC_LIVE` — public route, TLS, critical journeys and monitoring verified externally.
- `OPERATING` — service has an accountable operator, support route, monitoring and recovery evidence.
- `BLOCKED` / `ROLLED_BACK` / `RETIRED` — explicit exception or lifecycle outcome.

A successful CI run proves only the checks executed by that workflow. It does not prove production deployment, public reachability, backup restoration, security certification or customer acceptance.

## 9. Commercial model

SOFTWARE WORKS can serve:
1. IZAKHONO-owned portfolio products;
2. separately governed sister businesses and ventures;
3. external clients under written statements of work.

Each engagement must define scope, deliverables, milestones, acceptance, change control, support, hosting, third-party costs, data processing and intellectual property. For IZAKHONO-owned products, all commissioned work must be assigned to IZAKHONO under appropriate written agreements. For external clients, ownership and licensing must be explicitly negotiated; do not assume every client's IP belongs to IZAKHONO.

Keep each operating company, customer contract, bank account, revenue stream and cost allocation separate. IZAKHONO may provide shared engineering services without merging the legal or financial identity of each venture.

Potential revenue lines include discovery engagements, fixed-scope product builds, managed product engineering, maintenance/support retainers, hosting and managed platform services, and licensed reusable software. Do not promise delivery dates or fixed prices before discovery and capacity assessment.

## 10. Performance measures

Track:
- time from approved brief to validated prototype and first accepted release;
- delivery predictability and milestone variance;
- change failure rate, escaped defects and rollback frequency;
- automated test coverage appropriate to risk;
- security findings by severity and remediation age;
- availability, latency and incident recovery;
- infrastructure and model cost per product/customer;
- percentage of work delivered using maintained reusable assets;
- customer acceptance, retention and support resolution;
- source, data and deployment portability.

Do not optimise for raw code volume, number of AI agents, number of commits or superficial deployment counts.

## 11. Implementation sequence

### Wave A — Establish the operating layer
- Reconcile existing Builder, CODE, CI, HOST, FORTRESS, NODE01/Runtime Fabric and Command Centre contracts.
- Identify existing product intake, project, asset, incident, audit and release records.
- Define the canonical project lifecycle and evidence schema.
- Map capabilities to existing services; document gaps instead of creating duplicates.

### Wave B — Deliver one complete internal reference product
- Select a low-risk, internally owned product or tool.
- Run it through discovery, product brief, architecture, design, build, verification and staging acceptance.
- Record time, cost, defects, reusable assets and missing capabilities.
- Do not use a production financial or sensitive-data workload as the first proving ground.

### Wave C — Productise the engineering factory
- Add project templates, reusable design and code modules, test profiles and release manifests.
- Automate safe, reversible steps.
- Add AI workforce roles only where scoped contracts, authorization, evaluations and audit are in place.
- Give operators a unified project view in the Command Centre using existing control-plane boundaries.

### Wave D — Controlled portfolio adoption
- Onboard priority products one at a time.
- Reconcile ownership, data classification, payment, customer support and runtime requirements for each.
- Measure operational cost and revenue outcomes.
- Retire duplicate tools only after data export, recovery and replacement acceptance are proven.

### Wave E — External client capability
- Offer discovery and engineering services after the internal delivery pathway is repeatable.
- Use written agreements, client-specific access boundaries and independent data tenancy.
- Keep client source and data isolated; do not reuse confidential client assets across projects.

## 12. Initial acceptance criteria

The operating model is ready for a pilot only when:
1. a project can be registered with an accountable owner and approved scope;
2. discovery outputs and acceptance criteria are versioned;
3. architecture and design decisions are linked to the project;
4. work is stored in the canonical IZAKHONO source layer;
5. a reproducible build and test record exists for an immutable revision;
6. FORTRESS authorization and audit cover privileged operations;
7. staging deployment uses an identified, authorized execution substrate;
8. business acceptance, monitoring and rollback evidence are recorded;
9. no unapproved production action or paid resource is triggered;
10. the complete project record can be exported and independently reviewed.

Passing these criteria authorizes a controlled pilot only. It does not certify the entire IZAKHONO platform or establish production readiness for unrelated services.

## 13. Immediate engineering tasks

1. Map each lifecycle stage to existing repository services and identify the authoritative API/table for project state.
2. Reconcile the existing Command Centre project/asset/incident/audit foundation with the proposed project record; avoid duplicate schemas.
3. Inspect Builder's current capability boundaries and list what is implemented, tested, proposed or missing.
4. Define a versioned Software Works project manifest and acceptance-evidence contract.
5. Implement the project lifecycle through existing authenticated control-plane paths, with FORTRESS enforcement.
6. Build a first internal reference product through the complete pathway and publish a factual evidence report.
7. Only after the pilot passes, propose broader automation and commercial service packaging.

## 14. Explicit non-goals

- Do not copy Locastic's proprietary code, designs, documents or confidential processes. Learn from the public-facing service model and independently implement IZAKHONO's own capability.
- Do not create a parallel Builder, CI engine, hosting platform, deployment controller or Command Centre.
- Do not treat NODE01 as hardware.
- Do not make GitHub, Vercel, Supabase, Cloudflare or another SaaS vendor the canonical owner of IZAKHONO source, state or customer data.
- Do not provision paid infrastructure, change production DNS, rotate secrets, deploy production workloads or activate payment providers as part of this architecture document.
- Do not call the division operational, launched or production-ready until the acceptance evidence exists.

**Operating principle: Discover clearly. Design deliberately. Build once, reuse responsibly. Verify independently. Release safely. Operate continuously. Own the capability.**
