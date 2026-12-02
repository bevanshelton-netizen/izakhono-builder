# IZAKHONO DNS & SSL — Owned Platform v1

Status: architecture and implementation contract; not activated on public infrastructure.

## Objective

Provide an IZAKHONO-controlled, multi-tenant DNS and public TLS service for IZAKHONO websites and customer domains. DNS zones, record state, change history, certificate lifecycle and policy are managed by IZAKHONO HOST. The service must not depend on Vercel DNS or another website host.

## Existing baseline

- IZAKHONO HOST already includes a CoreDNS internal authoritative-DNS baseline.
- Caddy already provides edge TLS termination, on-demand TLS admission and persistent certificate storage.
- The current CoreDNS zone is only `izakhono.local`; it is not a public production zone.
- The current runtime has site provisioning and a TLS admission endpoint, but no public DNS zone-management API, DNSSEC signing workflow, secondary authoritative DNS, or externally verified delegation.
- A connected physical execution host is currently unavailable. No public service activation is possible until an approved execution host reconnects and passes preflight.

## Target architecture

### DNS control plane

- Keep CoreDNS for private service discovery and internal zones.
- Add Knot DNS as the public authoritative DNS engine. Knot provides authoritative primary/secondary service and DNSSEC signing.
- IZAKHONO HOST owns the zone catalogue, record model, validation, change approvals, serial generation, audit trail and publication jobs.
- The control plane renders validated zone data and publishes it to Knot through its authenticated control interface. No browser-to-DNS-server administration.
- Operate at least two authoritative nameservers in separate network and failure domains (for example ns1 and ns2). Do not advertise a secondary until it is actually serving and independently tested.
- Use hidden-primary topology where practical: control plane publishes to a hidden primary; public secondaries transfer zones over authenticated TSIG.
- DNSSEC is signed by the authoritative DNS layer. Publish DS records at the registrar only after DNSKEY/RRSIG validation and a tested rollback path.
- Support A, AAAA, CNAME, MX, TXT, CAA, SRV, NS, PTR where reverse-zone authority exists, and TTL controls. Enforce CNAME exclusivity and apex constraints.

### Public TLS / SSL

- Caddy remains the owned edge proxy and certificate lifecycle manager.
- Use ACME with a browser-trusted public certificate authority (initial adapter: Let's Encrypt). IZAKHONO owns issuance orchestration, hostname admission, storage, renewal, deployment, monitoring and audit.
- Do not invent a browser-trusted root CA. A self-created root certificate is not trusted by ordinary browsers and devices unless separately installed by each administrator.
- Default issuance uses HTTP-01 on the owned edge. Add DNS-01 only after an authenticated, narrowly scoped DNS challenge adapter is implemented and tested.
- Private keys remain on the execution host in protected Caddy storage; never put keys or ACME account secrets in Git, logs, browser responses or public API output.
- Certificate admission requires a provisioned hostname, approved tenant/domain ownership evidence, active DNS records and policy/rate-limit checks.
- Monitor expiry, renewal errors, issuer, SAN coverage, chain validity and public reachability. Never mark TLS verified from configuration alone.

### Registrar and global DNS dependency

IZAKHONO operates the authoritative DNS service, but a globally registered domain still needs a registrar and registry delegation. The owner retains registrar account control. Nameserver delegation and DS records are external registrar-side actions; no registrar changes are made without explicit approval.

## Tenant and security model

- Every zone belongs to a verified tenant and an explicitly verified domain.
- Domain control verification: DNS TXT challenge or registrar-supported verification; record evidence and timestamp.
- Roles: owner, DNS administrator, domain operator, read-only auditor. Enforce least privilege and MFA at the control plane.
- All writes require authenticated API calls, CSRF protection where browser sessions are used, schema validation, rate limits, idempotency, audit records and safe rollback.
- Use optimistic concurrency / zone serial checks to prevent lost updates.
- Block private, loopback, link-local, multicast and reserved destinations in public A/AAAA records unless an owner-authorised private-zone policy explicitly allows them.
- Protect against dangling CNAMEs, open recursion, zone-transfer exposure, cache poisoning, reflection/amplification, unauthorized AXFR/IXFR, DNS rebinding and certificate mis-issuance.
- Authoritative servers must not offer open recursion. Restrict AXFR/IXFR to authenticated secondary peers.
- Keep backups of zone source, signing metadata, DNSSEC key material and certificate state with encrypted off-host copies and tested restoration.
- FORTRESS controls secrets, privileged changes, anomaly alerts, audit retention and recovery.

## Provisioning workflow

1. Register tenant and domain.
2. Verify domain control.
3. Create zone and baseline records.
4. Validate zone syntax and policy.
5. Publish to hidden primary.
6. Replicate to independent secondary; verify SOA/NS/serial consistency.
7. Obtain owner approval for registrar NS delegation and (when DNSSEC passes) DS publication.
8. Verify from multiple independent public resolvers and authoritative endpoints.
9. Provision site and hostname.
10. Issue ACME certificate only after hostname admission and reachability checks.
11. Verify TLS chain, hostname, SANs, expiry and HTTPS content.
12. Record evidence and only then mark DNS/TLS acceptance verified.

## Acceptance gates

- Authoritative answers for each delegated zone over UDP and TCP port 53.
- Independent external resolvers return expected A/AAAA/CNAME/MX/TXT/CAA records.
- Two independent authoritative nameservers answer consistently; secondary failover is tested.
- DNSSEC validates from independent validators after DS publication.
- AXFR is denied to unauthorized clients and succeeds only for authenticated secondary.
- No open recursion.
- HTTP redirects to HTTPS; TLS chain is publicly trusted; hostname and SAN checks pass.
- ACME renewal is tested in staging before production issuance and renewed certificates are served without downtime.
- Private keys and tokens are absent from repository, logs and client responses.
- Backup and restore, node loss, DNS secondary failover and certificate recovery are tested.
- A live label requires current evidence for DNS, TLS, intended content, availability and security.

## Rollout sequence

1. Inspect and harden existing HOST control plane and Caddy configuration.
2. Implement public-zone data model, validation, API and audit trail.
3. Add Knot DNS primary and secondary roles; retain CoreDNS for internal DNS.
4. Add DNSSEC signing and key backup/rotation procedure.
5. Integrate zone publication with typed provisioning jobs.
6. Implement ACME issuance/renewal observability and safe admission.
7. Add independent DNS/TLS acceptance probes and regression tests.
8. Deploy to approved IZAKHONO execution hosts only after owner approval and capacity/network checks.
9. Pilot on a non-critical IZAKHONO-controlled domain before YHVH migration.
10. Migrate YHVH only after domain registration, DNS delegation, TLS, content and rollback are verified.

## Explicit non-goals

- Do not replace the global DNS root, ICANN/IANA registries or domain registrars.
- Do not claim a domain is registered merely because a DNS zone exists.
- Do not claim certificates are browser-trusted if self-signed or issued by an untrusted private CA.
- Do not change YHVH production DNS, registrar nameservers, Vercel configuration or website deployment as part of this design task.
- Do not buy services, upgrade plans, or make external commitments without owner approval.

## Current activation status

DESIGN RECORDED — NOT DEPLOYED. The enrolled IZAKHONO owner laptop is offline; there are no connected SentinelX execution hosts at the time of this work. No public DNS or SSL endpoint is running or verified from this change.
