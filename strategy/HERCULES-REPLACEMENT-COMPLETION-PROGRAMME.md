# IZAKHONO BUILDER — Hercules Replacement Completion Programme

**Status:** implementation programme; not a claim of production completion  
**Owner:** IZAKHONO AFRICA (Pty) Ltd  
**Canonical repository:** bevanshelton-netizen/izakhono-builder  
**Branch:** feature/hercules-replacement-completion

## Product mandate

Build an IZAKHONO-owned application creation and operations platform that absorbs the useful capability classes demonstrated by Hercules and improves them for IZAKHONO's portfolio and external customers. Hercules is a product benchmark only. It is not a runtime, source-of-truth, execution dependency, credit dependency, or deployment prerequisite.

The platform must let an authorised user describe an outcome in natural language, plan the work, create or modify a project, inspect and edit generated files, preview it, run tests and security checks, provision required services, deploy to an eligible Software NODE, observe the result, and roll back safely. It must support both guided visual workflows and professional code workflows.

## Non-negotiable IZAKHONO rules

- IZAKHONO owns source, project metadata, generated artifacts, build recipes, audit history, deployment manifests and customer relationship data.
- NODE01 is software identity, not a machine. Execution substrates are separately identified, replaceable and health-checked.
- Owned-first execution and hosting. External providers are optional, reversible adapters; no provider is the system of record.
- No proprietary AI-credit wallet, per-prompt charge, per-build charge or artificial usage meter. Commercial access is flat-rate and capacity-governed.
- No production secrets in source control or browser bundles. No arbitrary shell execution from owner-facing workflows.
- Every production action is permissioned, audited, idempotent where possible and evidence-gated.
- Never claim deployed/live/secure/complete without corresponding automated and human acceptance evidence.
- Each portfolio product remains independently deployable and must not depend on another product's runtime engine.

## Capability model

### 1. Natural-language project creation
- Outcome brief, clarifying questions only for genuinely blocking details, acceptance criteria and delivery plan.
- Project types: websites, ecommerce shops, marketplaces, portals, internal tools, APIs, automations, mobile/PWA experiences and AI agents.
- Generate a structured project specification before code changes.
- Keep a durable task graph with dependencies, owners, status, artifacts and evidence.
- Support pause/resume and autonomous continuation within granted permissions; escalate only for credentials, irreversible decisions, legal/compliance approval, spend approval or missing business facts.

### 2. Visual builder and code studio
- Responsive page and component canvas with selectable elements and property inspector.
- Section, layout, typography, colour, spacing, media and responsive breakpoint controls.
- Reusable design systems, themes, brand kits, component library and templates.
- Liquid-glass / 3D / shader-gradient visual engine with accessible fallbacks and reduced-motion support.
- Live preview at desktop, tablet and mobile sizes.
- Source editor, file tree, search, diffs, version history and controlled code patches.
- Visual changes must round-trip to source without silently destroying hand-written code.
- Accessibility checks, semantic HTML, keyboard navigation and performance budgets.

### 3. AI engineering workforce
- Separate planner, architect, implementer, reviewer, test engineer, security reviewer, release manager and documentation roles.
- Agents operate on scoped tasks and shared typed artifacts; no unbounded agent-to-agent loops.
- Require review gates for authentication, payments, personal data, financial actions, DNS changes, destructive migrations and production releases.
- Show task status, decisions, changed files, test evidence, blockers and capacity-neutral execution telemetry.
- Model providers are adapters. Support local/private model endpoints and deterministic native workflows where practical.

### 4. Build, test and release
- Reproducible builds, pinned dependencies and lockfiles.
- Unit, integration, contract, end-to-end, accessibility, performance and security tests appropriate to project risk.
- Build artifacts are immutable, content-hashed and retained in IZAKHONO's internal repository.
- Preview deployments are isolated from production data and secrets.
- Release promotion requires passing checks, owner policy and target runtime health.
- Atomic releases, health checks, rollback and post-release verification.
- Build queue with concurrency limits, leases, retry policy, cancellation and dead-letter handling.

### 5. Runtime and infrastructure control
- Software NODE registry with stable logical identity and separate replaceable execution binding.
- Native runtime, container orchestration adapter, edge routing, DNS, TLS, object storage, database and cache adapters.
- Provisioning workflow: customer → project → domain → DNS → site/runtime → TLS → mail → billing → acceptance.
- Provider-neutral deployment interface and portable manifests.
- Secrets manager interface, encrypted at rest, scoped access and rotation records.
- Backups, restore drills, disaster recovery and integrity evidence.
- External hosting may be used only as a reversible fallback, never silently substituted for the owned-first target.

### 6. Ecommerce and marketplace factory
- Generate independent storefronts and multi-vendor marketplaces.
- Catalogues, variants, pricing, stock, product media, collections, search and SEO.
- Cart, checkout, tax/shipping configuration, order lifecycle, refunds and customer notifications.
- Seller onboarding, commissions, payout ledger and seller dashboards for marketplace projects.
- Payment adapters including iKhokha and Stripe where merchant eligibility and technical approval permit.
- Marketplace adapters for Shopify, WooCommerce, Etsy, eBay, Amazon, Takealot and other channels only where official APIs, account permissions and regional eligibility allow.
- Inventory/order synchronisation must use idempotency, reconciliation and conflict handling. Never imply that a marketplace account is connected until OAuth/credentials and a successful test call are verified.
- Preserve each brand's separate identity, domain, customer data, pricing and accounting.

### 7. Integrations and automation
- Typed connector registry, OAuth consent, encrypted credential storage, scopes and revoke controls.
- Webhooks with signature validation, replay protection and event ledger.
- Scheduled workflows, triggers, conditional steps, retries, alerts and human approvals.
- Import/export for source, data and configuration; no vendor lock-in.
- Integration health dashboard and last-success evidence.

### 8. Portfolio and customer operations
- Multi-tenant organisation/workspace/project hierarchy.
- Role-based access, invitations, team audit trails and project-level permissions.
- Project portfolio dashboard, templates, reusable modules and shared infrastructure services.
- Customer onboarding, subscriptions, invoicing, support, capacity visibility and service status.
- Flat-rate plans; communicate fair-use capacity and queue priority without AI-credit balances.
- White-label customer workspaces where contractually permitted.

### 9. Observability and governance
- Build/deploy logs, structured events, traces, metrics and alerting.
- Runtime health, queue depth, failed jobs, provider health and release history.
- Audit log for identity, permission, credential, data and deployment actions.
- Security posture dashboard: dependency vulnerabilities, secret scanning, SAST, DAST where applicable, SBOM and signed artifacts.
- Privacy-by-design: collect only operationally necessary telemetry; no ad IDs, profiling or covert tracking.
- Retention, export and deletion controls appropriate to applicable law and customer contracts.

## Architecture boundaries

1. **Control plane:** organisations, projects, plans, permissions, task graph, build queue, release approvals and audit ledger.
2. **Builder plane:** project specifications, templates, visual editor, source workspace, code generation and preview.
3. **Execution plane:** isolated workers, build sandbox, test runners and artifact packaging.
4. **Runtime plane:** Software NODE registry, deployment adapters, edge, DNS, TLS, storage and databases.
5. **Integration plane:** provider adapters, OAuth, webhooks and automation runtime.
6. **Data plane:** tenant-isolated metadata, artifact store, logs and customer-owned data.

Keep interfaces typed and versioned. Do not couple a customer project to Hercules or to any single cloud provider. Do not introduce cross-product runtime dependencies.

## Delivery sequence and release gates

### Gate A — Baseline and evidence
- Map existing implementation to every capability above.
- Identify working, partial, simulated, missing and broken functionality with file references and test evidence.
- Record current runtime bindings, database status, secrets/configuration requirements and deployment blockers.
- Preserve existing working code; no broad rewrite without evidence.

### Gate B — Core authoring loop
- Complete project brief → specification → task graph → generated project → source editing → preview.
- Add visual page editing and round-trip source synchronization.
- Demonstrate creation and modification of a website, an ecommerce shop and a small internal application.

### Gate C — Engineering and safety
- Complete worker orchestration, isolated execution, test evidence, security gates, review and immutable artifact storage.
- Demonstrate cancellation, retry, recovery, audit trail and permission enforcement.
- Prove no secrets leak into artifacts or client bundles.

### Gate D — Owned deployment
- Deploy a preview and production release to an eligible owned runtime binding.
- Verify public reachability, DNS, TLS, health checks, logs, backups and rollback.
- If no eligible runtime binding is available, keep deployment blocked and report the exact missing evidence; do not substitute an unapproved provider.

### Gate E — Commercial and ecosystem readiness
- Complete tenant/workspace permissions, onboarding, flat-rate plans, connector consent and support operations.
- Complete ecommerce engine and at least one approved payment adapter in test mode before production payment enablement.
- Add external marketplace connectors only after API eligibility and account authorisation are proven.

### Gate F — Acceptance and Hercules retirement
- Run a repeatable acceptance suite covering new project creation, visual edit, source edit, preview, tests, deployment, monitoring and rollback.
- Complete security review, accessibility review, performance budgets, backup restore and customer acceptance.
- Remove Hercules runtime/account/credit dependencies from production paths.
- Hercules may remain a comparison reference only.

## Acceptance scorecard

A capability is **complete**** only when implementation, automated tests, operational evidence and acceptance are all present.

| Area | Required proof |
|---|---|
| Project creation | Create and reopen a real project from a natural-language brief |
| Visual editor | Edit a page visually and verify source round-trip |
| Code studio | Edit files, inspect diffs and restore a prior version |
| Agent workforce | Task graph, bounded execution, review and audit evidence |
| Build/test | Reproducible build and passing risk-appropriate test suite |
| Preview | Isolated preview URL and functional journey test |
| Deployment | Verified DNS/TLS/public reachability and healthy runtime |
| Rollback | Restore prior immutable release and verify service health |
| Ecommerce | Product → cart → checkout test → order record → refund test |
| Integrations | OAuth consent, scoped calls, webhook verification and revoke |
| Security | RLS/tenant isolation, secret scan, dependency scan and audit review |
| Accessibility | Keyboard and automated accessibility checks |
| Portability | Export source, data and deployment manifest without Hercules |
| Operations | Logs, metrics, alerts, backups and tested restore |

## Immediate engineering work

1. Inspect the existing native-builder package, autonomy, registry, website-factory, templates, runtime and security-gate implementations.
2. Produce a capability-to-code matrix; avoid duplicating existing engines.
3. Prioritise the complete authoring loop and actual visual editor, because a backend factory alone is not equivalent to a user-facing app builder.
4. Implement the highest-value missing capability as a small, tested vertical slice.
5. Run relevant tests and record commit SHA, test output and deployment evidence.
6. Continue through the release gates. Never mark a gate passed on documentation alone.

## Current known constraints

The Hercules workspace previously reported zero remaining build credits and no published app URLs for its 26 listed apps. This programme therefore treats Hercules as non-required. The existing IZAKHONO BUILDER repository already contains a native-builder package, worker/registry infrastructure, runtime foundations and validation scripts; these must be audited before implementation decisions. A repository or design document is not itself a running production service.
