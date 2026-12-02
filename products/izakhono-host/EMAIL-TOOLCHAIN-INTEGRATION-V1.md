# IZAKHONO MAIL — Unified Toolchain Integration Register v1

**Owner:** IZAKHONO Africa (Pty) Ltd  
**Product:** IZAKHONO HOST / IZAKHONO MAIL  
**Status:** Software architecture consolidated; production infrastructure and live delivery are NOT VERIFIED.  
**Last reviewed:** 2 December 2026

## 1. Purpose

This register makes the existing email-building tools one coherent product and operational workflow. It is an integration map and acceptance contract, not evidence that a public mail server, mailbox, DNS zone or external delivery route is live.

The canonical implementation is maintained in the IZAKHONO Builder repository. The separate Vercel projects are management/application surfaces only; Vercel is not the SMTP/IMAP mail server.

## 2. Canonical architecture

```text
IZAKHONO HOST — tenant / domain / identity control plane
        |
        +--> Domain ownership and DNS verification
        |
        +--> Mail Control Centre (owner/admin dashboard)
        |
        +--> Mailbox Provisioner
        |       |
        |       +--> private Stalwart JMAP adapter
        |       +--> least-privilege provisioning service account
        |
        +--> IZAKHONO MAIL — canonical transport and mailbox plane
        |       +--> Stalwart: SMTP, submission, IMAP, JMAP, DKIM, ACME
        |       +--> Roundcube: browser webmail
        |       +--> MariaDB: Roundcube state only
        |       +--> HOST EDGE/Caddy: shared public HTTPS edge
        |
        +--> Mail identity registry / message processor / outbox
        |       +--> SMTP transport adapters
        |       +--> inbound routing and deduplication
        |       +--> policy, quarantine and audit events
        |
        +--> FORTRESS security / rate limits / access policy
        +--> encrypted backups / restore / monitoring
        |
        +--> production acceptance evidence
                DNS + PTR + TLS + SPF + DKIM + DMARC
                SMTP send + inbound receive + IMAP + webmail
                backup restore + security + rollback
```

**Single-engine rule:** Stalwart is the canonical mail server for the owned HOST deployment. Do not run Docker Mailserver/Postfix/Dovecot as a second production engine for the same domain. Postfix/Dovecot/Rspamd references in older portfolio documents describe generic capabilities or legacy alternatives, not a second active Stalwart deployment. Roundcube is the canonical browser webmail client.

**Shared-edge rule:** HOST EDGE/Caddy owns public TCP 80/443. The mail stack must not start a competing public Caddy/reverse-proxy instance. Stalwart admin and JMAP/bootstrap endpoints remain loopback/private.

## 3. Toolchain inventory and integration contracts

| Tool / component | Canonical location | Responsibility | Integration / acceptance |
|---|---|---|---|
| Portfolio identity registry | `infra/mail-stack/platform-identities.json`, `mail/identities.json` | Platform, tenant and sender identity mapping | Unique identity; no unknown-domain sender activation |
| Portfolio mailbox manifest | `products/izakhono-host/mail/portfolio-mailboxes.yml` | Approved platform mailbox/alias catalogue | Every address tied to an approved tenant and verified domain |
| HOST email platform contract | `products/izakhono-host/EMAIL-PLATFORM-V1.md` | Customer-facing Activate Business Email contract | Domain verification precedes provisioning |
| Mail Control Centre | `products/izakhono-host/mail-control-centre*` | Domain, mailbox, delivery, security and backup operations | RBAC, audit, no false LIVE state |
| Stalwart service | `products/izakhono-host/mail/` | Canonical SMTP, submission, IMAP, JMAP, DKIM and mail ACME | One service instance; admin/JMAP private |
| Roundcube webmail | `products/izakhono-mail/runtime-v1/docker-compose.yml` | Browser mailbox client | Authenticated IMAPS/SMTP submission through Stalwart |
| Mailbox Provisioner | `products/izakhono-mail/src/mailbox-provisioner.mjs` | Create mailboxes after DNS checks | Private JMAP; scoped service account; no domain creation |
| Stalwart JMAP adapter | `products/izakhono-mail/src/stalwart-jmap.mjs` | Least-privilege server API integration | Reject public JMAP endpoint and over-privileged credentials |
| HOST SMTP bridge | `products/izakhono-host/runtime/mail-bridge/` | Application-originated mail | Dedicated sending mailbox; STARTTLS; From-address authorization |
| Mail API / outbox | `products/izakhono-mail/src/`, `infra/mail-stack/engine/` | Authenticated send requests, idempotency, durable queue and delivery events | No-SMTP state remains queued/awaiting; never claim delivered on acceptance alone |
| Message processor | `infra/mail-stack/mail-processor.mjs` | Normalize, validate, deduplicate, classify and route inbound messages | Unknown recipients fail closed; critical risk quarantined |
| DKIM signing and auth policy | `infra/mail-stack/engine/dkim-signer.mjs`, `mail-auth-policy.mjs` | Signing and sender policy logic | Domain-specific keys; alignment and signature verification |
| DNS control and readiness | `products/izakhono-mail/src/dns-control.mjs`, `infra/mail-stack/domain-readiness.json` | MX/SPF/DKIM/DMARC state and sender gates | Only independently verified domains may send |
| Inbound SMTP / routing | `products/izakhono-mail/src/inbound-smtp.mjs`, `resolver.mjs` | Inbound acceptance and recipient resolution | Known recipient only; persist and audit disposition |
| Security filtering | Stalwart policy and FORTRESS integration points | Abuse, malware/phishing controls, rate limits and security escalation | Fail closed for untrusted relay; alert and quarantine policy tested |
| Backup and restore | `products/izakhono-mail/runtime-v1/ops/backup.sh`, `restore.sh` | Encrypted mail-state backup and recovery | Offsite copy, integrity and restore proof required |
| Provider preflight | `products/izakhono-mail/runtime-v1/ops/preflight.sh`, `PROVIDER-ACCEPTANCE.sh` | Host, port, storage and provider suitability | Run only on an identified, owner-authorized execution host |
| Production acceptance | `products/izakhono-host/mail/MAIL-ACCEPTANCE.sh`, `infra/mail-stack/engine/mail-production-acceptance.mjs` | Real-world service acceptance | Independent send, receive, reply, DNS, TLS and restore evidence |
| CI / regression tests | `.github/workflows/izakhono-mail-runtime-ci.yml`, `mail-ci.yml`, other mail workflows | Static, unit, container and SMTP-stub validation | CI validates software only; never substitutes for public delivery tests |
| Operational host management | Runtime Fabric + SentinelX (optional) | Approved execution-host inspection and workload operation | NODE01 is a logical software identity; host identity and ownership are separate evidence |

## 4. Canonical domain and mailbox onboarding

The intended IZAKHONO corporate email identity is `bevans@izakhonoafrica.co.za`; the proposed mail endpoints are `mail.izakhonoafrica.co.za` and `webmail.izakhonoafrica.co.za`. This is an identity/configuration decision, not verified registration. The source readiness registry contains a 25 September 2026 unregistered observation; it is stale and must be replaced by a current registrar/registry and authoritative DNS check before activation. Keep sender identities disabled until ownership and live DNS are proven.

The first portfolio domains documented for the platform are:

- IZAKHONO Africa — `izakhonoafrica.co.za`
- Edu-Build — `edubuildshelton.org.za`
- Allegro Vibez — `allegrovibez.com`
- KORA Network — `streamkoraafrica.com`

The portfolio catalogue also contains additional product identities. No domain or mailbox may be activated merely because it appears in a source manifest.

For each tenant, the only permitted onboarding sequence is:

1. Confirm legal/administrative authority over the domain.
2. Verify domain ownership and authoritative DNS control.
3. Confirm the selected mail host and public IP pass the provider SMTP gate.
4. Configure the Stalwart mail domain and generate its exact DNS zone material.
5. Publish approved A/AAAA, MX, SPF, DKIM and DMARC records through the authorized DNS control plane.
6. Verify public DNS and PTR/rDNS from independent resolvers.
7. Create mailbox and aliases using the least-privilege JMAP provisioner.
8. Issue initial credentials once through an approved secret-delivery channel.
9. Verify SMTP submission, external outbound delivery, external inbound delivery, IMAPS, Roundcube and reply.
10. Verify encrypted backup and restore.
11. Record evidence and only then mark the domain/mailbox production-ready.

## 5. Email deliverability and corporate acceptance

A domain-native address is necessary for professional correspondence but is not sufficient by itself to guarantee acceptance. Corporate gateways may also evaluate SPF, DKIM, DMARC alignment, PTR/rDNS, TLS, IP/domain reputation, message content, attachments, rate and recipient policy.

For every outbound sender, preserve:

- authenticated SMTP submission;
- TLS certificate validity;
- SPF pass for the actual sending IP/relay;
- DKIM signature pass using the sender domain;
- DMARC alignment and policy;
- consistent forward and reverse DNS;
- clean/reputable sending IP and domain history;
- low-volume warm-up and complaint/bounce handling;
- monitored delivery events and suppression of invalid recipients.

A message accepted by the local SMTP server is not evidence of inbox placement. A provider's API success is not proof of recipient delivery. The recipient's actual rejection/bounce code must be captured and correlated with message ID before attributing the cause.

## 6. Current verified status — 2 December 2026

| Area | Current status |
|---|---|
| Source architecture and toolchain | Present in main repository; consolidation register added in this change |
| Canonical Stalwart/Roundcube architecture | Documented in source; no production runtime verified |
| Mail Control Centre and provisioner applications | Vercel projects exist; project metadata reports latest deployments READY, but team SSO protection is enabled and no external production acceptance is inferred |
| Execution host | No SentinelX host connected; one enrolled owner laptop is offline. This does not establish that no other infrastructure exists |
| Provider integrations | No saved SentinelX provider integrations currently available |
| Domain DNS / MX / PTR | Not independently verified for production |
| SPF / DKIM / DMARC | Not independently verified for production sender |
| SMTP outbound / inbound | Not verified against independent external mailboxes |
| IMAP / Roundcube login | Not verified against a production mailbox |
| Backups / restore | Scripts exist; production backup and restore evidence absent |
| Mailbox inventory | Source manifests exist; addresses are not thereby provisioned |
| Corporate deliverability | Not verified; obtain the exact rejection/bounce diagnostics before diagnosing any one cause |

**No production mailbox is declared live by this register.** The current state is software/source prepared, intended domain ownership not yet re-verified, infrastructure and external acceptance pending.

## 7. Immediate completion sequence

### Software work that can proceed without buying infrastructure

- Keep this register as the index for all mail tools and avoid duplicate engines.
- Run the mail-specific GitHub Actions workflows and fix any failing source/test checks.
- Reconcile older mail documentation so Stalwart/Roundcube remains the single canonical production stack.
- Ensure the Mail Control Centre reads one authoritative identity/readiness/evidence model.
- Ensure every UI status maps to evidence-backed states: `CONFIGURED`, `PENDING`, `DEGRADED`, `VERIFIED`, `FAILED`.
- Keep credentials, API keys and private DKIM material outside Git and chat.

### External activation gates

These require an identified, authorized host and approved provider/DNS access:

- provision or identify a suitable public Linux execution host;
- confirm static public IPv4 and clean reputation;
- obtain written/verified TCP 25 inbound and outbound availability;
- configure PTR/rDNS;
- configure authorized public DNS records;
- securely inject Stalwart and mailbox credentials;
- run independent external send/receive/reply tests;
- complete backup/restore and security acceptance.

No server purchase, subscription, DNS change, provider account connection, firewall exposure or production deployment is authorized by this source-code integration register. Those actions remain subject to the owner's explicit approval and a cost/change summary.

## 8. Definition of complete

IZAKHONO MAIL is complete for production only when all of the following are evidenced:

- one canonical Stalwart mail engine and Roundcube webmail;
- integrated tenant/domain/mailbox control plane;
- private, least-privilege mailbox provisioning;
- authenticated SMTP submission and IMAP access;
- inbound and outbound real-world mail flow;
- SPF, DKIM, DMARC alignment and PTR/rDNS pass;
- valid TLS for mail and webmail endpoints;
- reputation and abuse controls operational;
- backup stored off-host and successful restore demonstrated;
- FORTRESS policy, audit and incident handling active;
- all production domains and mailboxes show evidence-backed status;
- rollback and provider-replacement procedure tested.

Until then, software readiness must not be represented as a functioning corporate email service.
