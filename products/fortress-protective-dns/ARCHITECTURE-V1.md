# FORTRESS Protective DNS — Architecture v1

**Status:** Engineering specification / not deployed  
**Owner:** IZAKHONO  
**Security authority:** SHELTON FORTRESS

## 1. Purpose

Provide an IZAKHONO-owned protective DNS control and analysis layer that evaluates domain requests before recursive resolution. It is intended to reduce exposure to phishing, malware delivery, command-and-control (C2), DNS tunnelling and domain impersonation.

This is an original IZAKHONO design informed by general protective-DNS practices. It does not copy another vendor's proprietary software, data, branding or performance claims.

## 2. Non-negotiable design rules

- Owned-first: policy evaluation, tenant controls, event normalisation, correlation, audit, reporting and APIs are IZAKHONO-controlled.
- Replaceable inputs: external threat feeds and upstream resolvers are adapters, not the source of truth.
- Preserve current services: do not replace or reconfigure the existing authoritative CoreDNS service as part of this work.
- Separate DNS roles: authoritative DNS and protective recursive DNS are distinct services and network paths.
- Fail safely: monitoring-only is the initial operating mode; enforcement is explicit per tenant and policy.
- Explain decisions: every block or allow override has a reason code, policy version, evidence references and timestamp.
- Privacy: collect minimum query metadata; tenant isolation and retention controls are mandatory.
- No silent production changes: DNS delegation, resolver changes, firewall changes, public ports, customer enforcement and production cutover require a separately approved change plan.
- No live claims without evidence: repository artefacts are not proof of an operational DNS service.

## 3. Proposed architecture

    Managed endpoint / workload
              |
              v
    FORTRESS DNS Gateway
      - tenant and device identity
      - policy evaluation
      - policy-safe cache
      - decision and event record
              |
              +---- Block / safe response
              |
              v
    IZAKHONO Recursive Resolver
      - recursive resolution
      - DNSSEC validation
      - upstream transport policy
              |
              v
    Authoritative DNS hierarchy

    Threat-feed adapters ---> Feed normaliser ---> Domain intelligence store
    Local DNS telemetry ----> Behaviour analytics -> Risk scoring
    FORTRESS API/dashboard <- Decisions, incidents, evidence and audit

The existing CoreDNS authoritative baseline remains authoritative for its configured zones. It is not assumed to provide recursive threat filtering or DNSSEC-validating recursive resolution. Evaluate a dedicated recursive resolver (for example, an appropriately configured Unbound-class resolver) as a replaceable component. The FORTRESS gateway owns the policy decision boundary; the recursive resolver owns standards-compliant recursion and validation.

## 4. Service boundaries

### 4.1 DNS Gateway

- Accept DNS over UDP/TCP on approved internal interfaces.
- Identify tenant/device through approved network identity mapping; never trust a client-supplied tenant header.
- Normalise QNAME, QTYPE, response code and timing.
- Evaluate policy before forwarding.
- Forward allowed requests to the configured recursive resolver.
- Return policy-defined safe responses for blocked requests.
- Apply per-tenant rate limits and bounded caches.
- Emit structured decision events.

Initial scope is DNS UDP/TCP on private networks. DNS-over-HTTPS and DNS-over-TLS client ingress are later adapters, not prerequisites for v1.

### 4.2 Policy Engine

Decision order:
1. Validate request and resolve trusted tenant/device context.
2. Apply mandatory platform safety rules.
3. Apply tenant allow/deny exceptions with expiry and audit.
4. Evaluate curated threat intelligence.
5. Evaluate local behavioural signals.
6. Calculate explainable risk and confidence.
7. Return allow, monitor, block or review.

Tenant allow-lists must not silently override platform-mandatory protections. Emergency overrides are time-limited, attributable and audited.

### 4.3 Threat Intelligence Ingestion

Each feed adapter records provider/feed identifier, licence and permitted-use status, retrieval and publication times, feed version or checksum, indicator type/value/confidence/severity/expiry, and transformation/validation result.

Normalise domain indicators to a canonical form. Reject malformed entries, private/internal names unless explicitly authorised, invalid wildcard syntax and stale indicators. Deduplicate by indicator, source and version. Retain provenance so every decision can be explained.

Do not scrape, redistribute or claim access to proprietary datasets without a verified licence. Check availability, cost and usage rights before enabling any source.

### 4.4 Behaviour Analytics

V1 detection candidates:
- high-entropy or unusually long subdomain labels;
- excessive unique subdomains per registrable domain;
- unusual query volume or periodicity;
- rare-domain bursts and newly observed domains;
- abnormal NXDOMAIN ratios;
- suspicious TXT query patterns;
- known malicious infrastructure associations.

Behavioural findings are risk signals, not proof of compromise. Calibrate thresholds against representative baselines and evaluate false positives before enforcement.

### 4.5 FORTRESS API and Dashboard

Provide tenant policy and exception management; protected resolver/device inventory; threat and DNS anomaly events; decision explanations and evidence references; incident lifecycle and analyst notes; feed health and freshness; false-positive review; and immutable audit history for privileged actions.

## 5. Logical data model

- tenants: tenant identity, status, policy defaults and retention profile.
- dns_clients: tenant-scoped device/workload identity and approved network mapping.
- dns_policies: versioned rules, mode (monitor/enforce), scope and activation window.
- dns_exceptions: allow/deny exception, justification, owner, expiry and approval record.
- threat_sources: source identity, licence status, health and ingestion schedule.
- threat_indicators: canonical indicator, type, confidence, severity, first/last seen, expiry and provenance.
- dns_decisions: tenant/client, minimised query or query hash, qtype, action, reason codes, policy version and timestamp.
- dns_behaviour_features: aggregated time-window features; avoid storing raw payloads.
- security_incidents: severity, status, evidence links, owner and resolution.
- audit_events: actor, action, object, before/after hashes, reason and timestamp.

All tenant-owned records require tenant scoping at database and service layers. Sensitive raw query retention is disabled by default; configurable retention and deletion jobs must be tested.

## 6. Proposed API contract

- GET /api/v1/dns/health — component and dependency health, without secrets.
- GET /api/v1/dns/policies and POST /api/v1/dns/policies — list and create versioned policy drafts.
- POST /api/v1/dns/policies/{id}/activate — activate only after authorisation and validation.
- GET /api/v1/dns/decisions — tenant-scoped, paginated decision history.
- GET /api/v1/dns/incidents — tenant-scoped incident view.
- POST /api/v1/dns/exceptions — request a time-limited exception with justification.
- GET /api/v1/dns/feeds/health — feed freshness and ingestion status.

All write operations require authenticated role-based access, CSRF protection where browser sessions are used, input validation, rate limiting and audit events. Do not expose an unauthenticated DNS policy administration API.

## 7. Modes and enforcement safety

- Observe: collect baseline telemetry; no blocking.
- Monitor: calculate and record decisions; requests continue.
- Enforce-canary: block only high-confidence indicators for a named test group.
- Enforce: tenant-approved policy applied to approved clients.
- Emergency-disable: revert the affected policy to monitor mode without disabling DNS resolution.

Default deployment mode is Monitor. A block response must be deterministic and documented (for example, REFUSED or NXDOMAIN according to policy); do not redirect users to arbitrary sinkhole pages. Every enforcement action must be reversible by policy-version rollback.

## 8. Security and resilience requirements

- TLS for management/API traffic; mTLS or equivalent workload identity between internal services.
- DNSSEC validation at the recursive resolver; test bogus and expired signatures.
- Least-privilege service accounts and non-root containers.
- Secrets supplied at runtime from an approved secret store; never committed to source.
- Network segmentation: management plane is not reachable from public DNS interfaces.
- Per-tenant quotas, request limits and bounded memory/cache.
- Feed ingestion is sandboxed and cannot execute feed content.
- Signed/versioned policy bundles with integrity verification.
- Backups, restore tests and audit integrity checks.
- Health checks distinguish gateway, policy store, resolver and feed dependency states.
- Resolver outage behaviour is explicitly tested; do not silently bypass FORTRESS policy.

## 9. Testing and release gates

Unit/integration tests cover domain canonicalisation and IDNA edge cases; policy precedence and tenant isolation; stale/expired indicator handling and provenance; resolver forwarding and DNSSEC validation; cache invalidation; duplicate feed ingestion; API authorisation and audit completeness; privacy retention/deletion; and rate-limit/malformed-packet resilience.

Security validation covers controlled phishing/malware test domains; benign lookalikes and false positives; synthetic DNS tunnelling in an isolated lab; high-volume and NXDOMAIN anomaly simulations; cross-tenant access attempts; feed poisoning/malformed feeds; resolver failure; gateway restart and rollback.

Never run attack simulations against third-party or customer networks without explicit scope and authorisation.

Promotion gates:
1. Code review and dependency/security checks pass.
2. Unit/integration suite passes.
3. Isolated lab tests pass with recorded evidence.
4. False-positive review is signed off.
5. Monitoring-only canary operates through an agreed observation window.
6. Owner approves exact clients, policy, resolver, network changes and rollback plan.
7. Enforcement is enabled for a small canary and verified.
8. Wider rollout proceeds by tenant with rollback evidence.

## 10. Delivery sequence

- P0 — Repository discovery: map existing FORTRESS API, auth, tenant, audit, migrations and IZAKHONO HOST DNS components before implementation.
- P1 — Domain intelligence core: canonicalisation, provenance-aware indicator store, feed adapter interface and deterministic policy evaluator.
- P2 — DNS gateway prototype: isolated local gateway and recursive resolver; no public binding.
- P3 — FORTRESS integration: authenticated APIs, tenant controls, audit and dashboard.
- P4 — Behaviour analytics: aggregated features and explainable anomaly signals.
- P5 — Lab validation: synthetic test corpus, DNSSEC and failure-mode tests.
- P6 — Monitoring canary: approved private test clients only.
- P7 — Controlled enforcement: explicit owner approval and change record.
- P8 — HOST integration: staged integration with IZAKHONO HOST and mail services after independent acceptance.

## 11. Definition of done for v1

- FORTRESS explains each allow/monitor/block decision with policy version and evidence.
- Tenant isolation is demonstrated by automated negative tests.
- Feed provenance, freshness, licence status and expiry are visible.
- DNSSEC validation and resolver failure behaviour are tested.
- Monitor mode is the default and enforcement requires explicit approval.
- False-positive review, exception expiry and rollback are operational.
- Audit and privacy controls pass tests.
- No production DNS delegation or public cutover is implied by repository completion.

## 12. Current implementation truth

This file is a design specification only. It does not mean the gateway, resolver, threat feeds, API, dashboard, DNS policies or host deployment exist or are running. Physical activation and production DNS changes remain separate, evidence-gated work.
