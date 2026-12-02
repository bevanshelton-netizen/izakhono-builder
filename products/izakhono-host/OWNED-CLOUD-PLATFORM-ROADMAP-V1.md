# IZAKHONO Owned Cloud Platform — Roadmap v1

**Purpose:** Replace strategic dependence on Vercel, Cloudflare, GitHub and adjacent SaaS infrastructure with IZAKHONO-owned products, control planes, data and operational capability.

**Status:** Architecture and delivery roadmap. This is not a claim that the replacement services are deployed, production-ready or globally available.

## 1. Ownership rule

IZAKHONO owns the product identity, user experience, control plane, APIs, configuration, data governance, security policies, deployment definitions and intellectual property of its cloud platform.

Where useful, proven open-source engines may be adopted, hardened, integrated and progressively replaced. Reuse is not the same as outsourcing ownership: maintain an SBOM, license review, fork/patch policy, upstream monitoring, reproducible builds, migration path and ability to operate without a vendor's hosted control plane.

Do not reimplement mature cryptography, DNS standards, TLS, routing or storage protocols merely for branding. Own the integration, policy, control plane and operational capability; use independently reviewed implementations.

## 2. Product map — IZAKHONO equivalents

| External dependency being replaced | IZAKHONO-owned product capability | Required scope |
| --- | --- | --- |
| Vercel | **IZAKHONO HOST / LAUNCH** | Git-to-build, buildpacks and containers, previews, environments, deployments, rollbacks, domains, TLS, edge routing, logs, health, autoscaling and secrets injection. |
| Cloudflare | **IZAKHONO EDGE** | Authoritative DNS, recursive resolver, CDN/cache, reverse proxy, WAF, bot/rate controls, DDoS response integration, origin shielding, traffic analytics and private network access. |
| GitHub | **IZAKHONO CODE** | Git hosting, repositories, branches, reviews, issues, releases, webhooks, package/container registries, CI runners, artifact provenance and backups. |
| GitHub Actions | **IZAKHONO PIPELINE** | Isolated build runners, workflow orchestration, test gates, signing, SBOM generation, artifact promotion and deployment approvals. |
| Cloud object storage | **IZAKHONO VAULT / OBJECT** | S3-compatible object storage, versioning, retention, lifecycle, encryption, replication, access policy and verified restore. |
| Supabase / managed backend | **IZAKHONO DATA** | Managed PostgreSQL, database provisioning, migrations, backups, connection pooling, tenant isolation, APIs and realtime services. |
| Auth0 / hosted identity | **IZAKHONO IDENTITY** | SSO, OAuth/OIDC, passkeys, MFA, service identities, customer identity, role and policy management, secure recovery. |
| Hosted secrets services | **IZAKHONO KEYSAFE** | Secret storage, KMS integration, key rotation, signing, short-lived credentials, audit and break-glass custody. |
| Hosted observability | **FORTRESS OBSERVE** | Metrics, logs, traces, alerting, asset inventory, security telemetry, incident management and audit evidence. |
| Managed email / messaging | **IZAKHONO MESSAGING** | Transactional email, inbound routing, queues, SMS/WhatsApp integrations through approved providers, delivery evidence and abuse controls. |
| Hosted AI gateways | **IZAKHONO AI GATEWAY** | Model routing, provider abstraction, local model support, budgets, policy, prompt/tool audit, evaluation and fallback. |
| Hosted backup and recovery | **IZAKHONO CONTINUITY** | Encrypted immutable/offline backups, cross-failure-domain copies, recovery orchestration, restore tests and continuity reporting. |
| Hosted analytics | **IZAKHONO INSIGHTS** | Privacy-respecting product, infrastructure, usage, performance and business analytics under customer data policies. |
| Hosted support / status | **IZAKHONO SERVICE DESK** | Customer tickets, incident notices, status pages, knowledge base, escalation and service-level reporting. |

Names above are working product labels, not a claim that separate products have already been launched.

## 3. Existing foundation to preserve and inspect

The IZAKHONO HOST repository already contains a runtime foundation with a Node control plane, Caddy edge proxy, CoreDNS private service discovery, PostgreSQL, object storage and Valkey-related services, plus the initial private .iz DNS-zone and registry work.

Preserve and assess these components before adding parallel infrastructure:
- Caddy remains the current edge proxy and TLS automation component; it is not by itself a global CDN or full Cloudflare replacement.
- CoreDNS remains suitable for internal service discovery and private resolver functions; public authoritative DNS needs a deliberate authoritative-primary/secondary design, DNSSEC and independent failure domains.
- PostgreSQL remains the relational data foundation, subject to tenant isolation, backup, recovery and security review.
- Object storage requires a fresh license, maintenance, security and feature assessment before production adoption. Do not assume the existing MinIO component is a safe long-term choice; evaluate actively maintained alternatives and verify the exact upstream status and compatibility before migration.
- Valkey and existing mail services remain candidates pending dependency, persistence, license and operational review.

No component is production-ready merely because it exists in a repository or Compose file.

## 4. Recommended service architecture

### A. IZAKHONO CODE — source of truth

Deploy an internally controlled Git forge and artifact registry on IZAKHONO infrastructure. A self-hostable Forgejo deployment can provide a migration bridge for Git repositories, package registries and workflow definitions; its Actions runners are separate execution components and must be isolated from the forge control plane.

The long-term IZAKHONO CODE product must own the user experience, identity integration, policy, repository lifecycle, audit, backups and API contract. Keep signed, independently restorable bare Git mirrors and portable repository exports.

Do not migrate the only copy of an important repository until the new service has passed acceptance tests and recovery exercises.

### B. IZAKHONO PIPELINE — isolated build and release

Use disposable, isolated runners with no standing production credentials. Build from pinned source and dependencies. Test, scan, generate SBOM and provenance, sign artifacts, store immutable outputs, then promote the exact same artifact between environments. Production deployment requires explicit policy gates, rollback and audit.

Untrusted pull-request code must never receive secrets or production network access.

### C. IZAKHONO HOST / LAUNCH — application cloud

The control plane provisions application resources, environments, domains, certificates, secrets references, resource limits, health checks, logs, deployments and rollback. Workloads run on IZAKHONO-controlled or explicitly approved infrastructure. Separate management plane from workload plane. Use immutable images and infrastructure-as-code.

A self-hostable PaaS may be used as a temporary engine only after license, security and architecture review. The IZAKHONO product must not depend on a vendor-hosted control plane.

### D. IZAKHONO EDGE — network and delivery

Build in layers:
1. DNS registry, authoritative primary and independently operated secondary.
2. Recursive resolver and opt-in private .iz resolution.
3. Edge reverse proxies, TLS termination, origin shielding and health-aware routing.
4. Cache/CDN nodes in locations where IZAKHONO has verified hardware, transit and peering.
5. WAF, abuse controls, rate limiting, bot signals and incident response.
6. Multi-provider or multi-network DDoS resilience and origin failover.

A software stack alone cannot reproduce Cloudflare's global anycast footprint, backbone, peering or DDoS absorption. Those require physical points of presence, transit, peering, upstream carriers and sufficient capacity. Until those are independently established, use measured upstream protection as a replaceable fallback, and do not claim global CDN or DDoS equivalence.

### E. IZAKHONO VAULT / OBJECT and DATA

Provide object, block and relational data services with tenant-scoped access, encryption, lifecycle policy, versioning, retention and independently tested recovery. Select storage engines only after feature compatibility, license, performance, security and failure testing. Test actual application workloads and restore complete datasets before migration.

### F. IDENTITY, KEYS and FORTRESS

Use a central identity and policy plane, separate human and workload identities, phishing-resistant MFA for privileged users, short-lived credentials, least privilege, multi-person approval for root keys and destructive operations, central audit and immediate revocation. FORTRESS receives security events and coordinates approved containment. AI agents receive narrow, revocable service identities and never unrestricted root access.

## 5. Control plane and service boundaries

The platform is a collection of separately secured services, not one giant administrator account.

Core platform services:
- organization, tenant and project catalogue;
- identity, roles, policy and service-account management;
- asset/dependency inventory and cost allocation;
- provisioning and reconciliation engine;
- secrets broker and signing service;
- DNS, domain and certificate lifecycle;
- build, artifact, deployment and rollback orchestration;
- telemetry, audit and incident events;
- backup, restore and disaster recovery;
- customer portal, operator console and documented APIs.

Every service must have a defined owner, data classification, API contract, permissions, SLO, recovery objectives, dependency list and exit plan.

## 6. Migration strategy — reversible and evidence-led

**Phase 0 — inventory and protect**
- Inventory current owned hardware, network connectivity, storage, repository dependencies, credentials, domains, backups and existing deployments.
- Verify physical host reachability, capacity, power, network, operating system, patch state and recovery access.
- Create encrypted backups and test restoration.
- Keep current external services intact as fallbacks.

**Phase 1 — owned source and build**
- Stand up IZAKHONO CODE in an isolated test environment.
- Mirror repositories; verify commit history, branches, tags, large files, issues and permissions where migration scope requires.
- Stand up isolated pipeline runners and test builds.
- Prove artifact signing, provenance, backups and recovery.

**Phase 2 — owned HOST**
- Connect the source forge and pipeline to the HOST control plane.
- Deploy a non-critical test application.
- Verify TLS, domain routing, logs, health checks, secrets handling, rollback, restore and external reachability.
- Do not migrate revenue-critical services until acceptance gates pass.

**Phase 3 — owned EDGE and DNS**
- Deploy private .iz resolver and authoritative service first.
- Add public-domain DNS and edge services only after independent authoritative nodes, DNSSEC, public reachability, DDoS plan, monitoring and rollback are verified.
- Keep existing public DNS and CDN routes available until the new path has passed controlled traffic tests.

**Phase 4 — data, identity and continuity**
- Add owned identity, secrets, object storage, managed database, backups and observability.
- Migrate service by service with data validation, customer notice where required and tested rollback.

**Phase 5 — reduce external dependency**
- Shift traffic and workflows in controlled stages.
- Retain provider-independent backups and emergency fallback paths.
- Remove an external dependency only after no critical workflow relies on it and the owner has approved removal.

## 7. Acceptance gates

A replacement is accepted only when evidence demonstrates:
- IZAKHONO-controlled administration and documented ownership boundaries;
- successful authentication, authorization and tenant isolation tests;
- reproducible build and deployment from IZAKHONO CODE;
- independent backups and successful restore;
- security scanning, patching, audit and incident response;
- DNS, TLS, network reachability and failover tests appropriate to the service;
- measurable performance and capacity under realistic load;
- service health, logs, alerts, rollback and operator runbooks;
- export and exit path without vendor lock-in;
- explicit owner approval before production cutover or external service cancellation.

## 8. Status vocabulary

Use these labels accurately:
- **DESIGNED** — architecture documented.
- **CODE COMMITTED** — code exists in a repository.
- **TESTED** — specified tests passed with evidence.
- **DEPLOYED** — installed on a verified target.
- **LIVE** — serving real traffic with independent checks.
- **MIGRATED** — production workloads/data have moved and been validated.
- **RETIRED** — old dependency is no longer required and owner approved its removal.

## 9. Current status and constraints

This roadmap is an architecture document. It does not establish that IZAKHONO owns or operates a verified data centre, global network, CDN footprint, public DNS service, source forge, production CI fleet or fully independent cloud.

Existing HOST repository work is on a development branch and has not been represented as merged, deployed or live. SentinelX previously showed no active connected host, so physical infrastructure activation requires a fresh, explicit verification and owner-approved change plan.

**Operating principle:** IZAKHONO owns the platform and the customer relationship; external engines and carriers are replaceable components, never the permanent centre of control.
