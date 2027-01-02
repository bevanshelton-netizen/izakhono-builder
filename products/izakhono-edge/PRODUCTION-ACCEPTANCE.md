# IZAKHONO EDGE — Production Acceptance

This checklist is the release gate. A checked source-code task is not a checked operational task. Record an evidence reference, timestamp and responsible operator for every passed gate.

## A. Ownership and inventory

- [ ] IZAKHONO legal/control ownership of each domain and zone documented.
- [ ] Execution locations, administrators and network providers inventoried.
- [ ] Public IPv4/IPv6 allocations and routing authority verified.
- [ ] ASN and BGP authority verified before any anycast claim.
- [ ] Upstream transit, peering and DDoS arrangements documented.
- [ ] No production credentials or private keys stored in Git.

## B. Control plane

- [ ] Tenant and operator authentication verified.
- [ ] Role-based authorization and FORTRESS approval gates tested.
- [ ] Zone, route, origin, certificate and policy CRUD uses versioned contracts.
- [ ] Signed configuration artifact generated and verified.
- [ ] Configuration rollout is staged, atomic and reversible.
- [ ] Audit event persists before privileged activation.
- [ ] Cross-tenant access tests deny by default.

## C. DNS ownership and authority

- [ ] Domain owner publishes the issued TXT challenge at the exact challenge name.
- [ ] Independent trusted resolvers return the exact expected TXT proof.
- [ ] Challenge expiry, replacement, replay and DNS propagation behaviour tested.
- [ ] Zone ownership is marked verified only after the matching proof is observed.
- [ ] Existing DNS records remain unchanged during ownership verification.
- [ ] Primary authoritative service passes zone syntax and consistency checks.
- [ ] At least one secondary is operated in an independent failure domain.
- [ ] Zone transfer is authenticated and restricted.
- [ ] DNSSEC signing and rollover tested where enabled.
- [ ] External resolver checks confirm delegation, authoritative answers and DNSSEC chain.
- [ ] Existing MX, SPF, DKIM, DMARC and service records preserved during migration.

## D. TLS and gateway

- [ ] Public TCP/80 and TCP/443 reach the intended owned edge.
- [ ] ACME issuance and renewal pass against the public hostname.
- [ ] TLS chain, hostname, protocol and expiry checks pass externally.
- [ ] Hostname admission rejects unprovisioned tenants.
- [ ] Origin authentication and host-header validation pass.
- [ ] Health-based origin selection and maintenance mode tested.
- [ ] Rollback to the previous gateway configuration tested.

## E. WAF and abuse protection

- [ ] OWASP CRS baseline installed and version-pinned.
- [ ] Positive/negative request corpus passes.
- [ ] False-positive review process documented.
- [ ] Per-tenant rate limits and burst controls tested.
- [ ] Request body, header and connection limits enforced.
- [ ] Security event access is restricted and retention bounded.
- [ ] No behavioural profiling, ad IDs or cross-customer tracking.

## F. Cache and storage

- [ ] Tenant/host is part of cache namespace and cache-key policy.
- [ ] Authenticated, private and personalized responses bypass shared cache by default.
- [ ] Cache purge is tenant-scoped and audited.
- [ ] Object upload/download authorization and size limits tested.
- [ ] Checksums and signed object metadata verified.
- [ ] Storage backup and isolated restore passed.

## G. Workers

- [ ] Runtime isolation boundary independently reviewed.
- [ ] CPU, memory, wall-clock, concurrency and egress quotas enforced.
- [ ] No host filesystem or privileged container access.
- [ ] Secret access uses scoped runtime references.
- [ ] Tenant escape, resource exhaustion and network abuse tests pass.
- [ ] Kill switch and deployment rollback tested.

## H. Multi-site / global claims

- [ ] Second edge site is independently reachable and operational.
- [ ] Config/policy replication is authenticated and versioned.
- [ ] DNS secondary and failover tests pass across failure domains.
- [ ] Regional health routing and failback are tested.
- [ ] Anycast routes are visible from independent looking glasses before anycast is claimed.
- [ ] DDoS capacity and upstream response are contractually and technically verified.
- [ ] Capacity and latency are measured at every claimed location.

## I. Customer cutover

- [ ] Existing DNS zone exported and compared record-by-record.
- [ ] TTL reduction plan and propagation window documented.
- [ ] Mail and verification records are protected.
- [ ] Staging hostname and customer acceptance pass.
- [ ] Cutover is approved by the domain owner.
- [ ] Rollback records and previous provider route are ready.
- [ ] Public HTTPS, origin content, cache, WAF and monitoring are independently verified.

## Status vocabulary

- NOT_STARTED — no implementation evidence.
- IN_PROGRESS — work underway, not accepted.
- BLOCKED — dependency or approval absent.
- PASS — evidence is current and independently verifiable.
- FAIL — test failed or evidence invalid.
- NOT_APPLICABLE — documented reason and approver.

Never convert IN_PROGRESS or BLOCKED into PASS because CI succeeds.

## Route verification gate (code implemented; operational proof pending)

- [ ] Zone has a current ownership proof and is marked verified.
- [ ] Route is pending and its hostname is inside the verified zone.
- [ ] WAF policy is active and belongs to the same tenant.
- [ ] Origin is HTTPS on the approved port, has no embedded credentials, and resolves only to approved public addresses using a trusted resolver.
- [ ] Certificate for the exact route hostname is issued and unexpired.
- [ ] Locked state is rechecked after origin inspection to prevent a time-of-check/time-of-use race.
- [ ] Verification writes an audit event in the same transaction.
- [ ] Route stops at `verified`; public activation remains a separate, explicitly approved release operation.
- [ ] Origin resolver adapter, certificate inventory and PostgreSQL behaviour pass staging integration tests.

The current implementation is a control-plane gate, not a live network probe. It does not fetch the origin, follow redirects, issue certificates, edit DNS, change gateway configuration or activate public traffic.


## Native gateway implementation status — 30 December 2026

**Status: IN PROGRESS — source implementation and CI validation only. Not a production acceptance.**

Implemented in `gateway/`:
- host and path routing with explicit static infrastructure routes;
- conservative WAF baseline checks for traversal, common reconnaissance paths, obvious injection markers, method abuse and header bounds;
- deterministic Knot-compatible DNS zone rendering, signed tenant-scoped zone revisions, and a rollback-safe local Knot activation adapter with SOA serial verification;
- signed tenant route bundle loading, Ed25519 verification and in-process revision rollback rejection;
- fixed configured HTTPS tenant origins, with no client-selected upstream;
- unknown-host denial, request method/path/body limits, bounded request rate limits and upstream timeouts;
- private Caddy-to-gateway proxy attestation before trusting forwarded client IP;
- baseline security response headers and bounded public static response cache;
- authenticated cache purge and operational health counters;
- container image, HOST Compose integration and automated gateway tests.

Still required before deployment:
- CI green on the final branch head, including Compose validation and image build;
- production Ed25519 public key provisioned from FORTRESS/KMS and signed tenant bundles generated by the existing EDGE control plane;
- verified deployment target and owned network capacity;
- public DNS delegation and independent external DNS verification;
- public TLS issuance/renewal and external HTTPS probes;
- Coraza/OWASP CRS WAF integration and positive/negative security corpus;
- persistent/shared cache, tenant-scoped audited purge and cache invalidation;
- production logs/metrics/alerts, backup/restore, origin outage and rollback exercises;
- customer/owner approval for any public DNS or traffic cutover.

The new gateway must not be marked LIVE until every applicable gate above has current evidence.
