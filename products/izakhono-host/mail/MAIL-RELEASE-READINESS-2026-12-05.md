# IZAKHONO MAIL — Release Readiness Audit
Date: 2026-12-05
Status: SOURCE IMPLEMENTED / RUNTIME NOT VERIFIED / NOT LIVE

## Executive decision

Continue the existing IZAKHONO MAIL implementation in `products/izakhono-host`. Do not create a second mail product or a second Stalwart instance. NODE01 remains the software orchestration identity; mail services run only on a separately approved, reachable execution environment.

No production activation, public DNS change, domain purchase, mailbox creation, external outreach, or customer migration is authorised by this audit.

## What exists in source

- `mail/node01-mail-engine.mjs` and `mail/identities.json`: identity planning and manifest validation.
- `products/izakhono-host/mail/docker-compose.mail.yml`: canonical Stalwart service definition with persistent named volumes and loopback-only admin/bootstrap listeners.
- `products/izakhono-host/runtime/mail-bridge/server.mjs`: authenticated HTTP-to-SMTP sending bridge.
- `products/izakhono-host/mail-control-centre.ts`, view model, UI and tests: domain/mailbox health contracts and an executive control-centre shell.
- `products/izakhono-host/mail/MAIL-ACCEPTANCE-REAL.sh`: read-only DNS and IMAPS network preflight.
- `products/izakhono-host/mail/MAIL-PROVISIONING-RUNBOOK.md`: portfolio provisioning workflow.

These are source/configuration assets. Their presence does not prove a running server, public DNS, successful message delivery, or customer readiness.

## Live environment observations

- SentinelX currently reports no connected execution hosts available for operations.
- SentinelX currently reports no saved infrastructure integrations.
- The private namespace/VPN work has a previously verified blocker: no WireGuard UDP endpoint is configured. This is not a public mail runtime.
- No live Stalwart, SMTP, IMAP, TLS, inbound delivery, outbound delivery, backup/restore, or end-to-end mailbox acceptance evidence was available in this audit.

Therefore: runtime activation is BLOCKED; customer mailboxes must remain PENDING; do not publish MX records or change existing mail routing.

## Release blockers to close

### P0 — Establish a reachable, approved runtime
1. Identify an IZAKHONO-owned execution environment or explicitly approve a reversible interim runtime.
2. Bind it to the existing NODE01/IZAKHONO HOST control plane without renaming NODE01 as hardware.
3. Verify persistent storage, encrypted backups, restore path, public IPv4/IPv6, firewall and required mail ports.
4. Verify FORTRESS secret delivery and audit controls before supplying any recovery or SMTP credentials.

### P0 — Confirm domain authority and avoid mail disruption
1. Verify registrant authority and authoritative DNS in the owner's registrar accounts for each intended domain.
2. Export and preserve existing MX, SPF, DKIM, DMARC and mail-provider records before proposing any change.
3. Begin with one confirmed IZAKHONO-controlled domain; do not bulk-activate the portfolio.
4. Keep every unverified domain in PENDING_DOMAIN state.

### P0 — Harden the mail bridge before exposure
The current bridge is a useful internal sending adapter, not yet a public multi-tenant mail API. Before exposure:
- enforce sender-domain and mailbox authorization against the tenant identity;
- validate recipient and sender address formats and reject header/envelope mismatches;
- add request rate limits and per-tenant sending quotas;
- implement durable idempotency rather than only echoing an idempotency header;
- return a 413 response on oversized request bodies and safely drain/reject the request;
- keep health output minimal and avoid disclosing internal transport topology;
- add structured audit events without logging message bodies or credentials;
- test token rotation, expiry, replay, abuse and failure handling;
- verify authenticated TLS to Stalwart using a dedicated least-privilege sender identity.

### P1 — Consolidate mail runtime configuration
There are multiple historical mail compose definitions in the repository. The canonical service documented by `products/izakhono-host/mail/README.md` is `products/izakhono-host/mail/docker-compose.mail.yml`, with shared named volumes and a shared private mail network. Reconcile old compose files and all hostname defaults against the canonical runtime before any activation. In particular, ensure the configured mail hostname, certificate names, MX target, bridge SMTP mode/port and webmail route are identical across configuration and DNS intent.

The runbook's generic Postfix/Dovecot/Rspamd description must be labelled as conceptual alternatives; the current canonical engine is Stalwart. Do not run the legacy and canonical Stalwart compose definitions concurrently against the same volumes.

### P1 — Connect the control centre to live evidence
The current HTML control-centre UI renders a static empty snapshot. Wire it to an authenticated, read-only control-plane API and show:
- last successful probe time and evidence source;
- per-domain DNS/TLS/SPF/DKIM/DMARC checks;
- SMTP submission and IMAP authentication results;
- inbound/outbound test-message correlation IDs;
- mailbox quotas, backup age and last restore test;
- incidents and tenant-scoped audit history.

A dashboard status must never infer LIVE from configuration alone.

## Required acceptance evidence before LIVE

1. Domain ownership and DNS authority verified.
2. MX and mail-host A/AAAA records resolve correctly.
3. SPF, DKIM signing/verification and DMARC alignment pass.
4. SMTP submission succeeds over authenticated TLS.
5. IMAPS succeeds with valid public TLS.
6. An external sender delivers into the mailbox.
7. The mailbox sends to an external recipient and receives a reply.
8. Webmail and IMAP show the same mailbox state.
9. Tenant isolation, abuse controls and administrator audit pass.
10. Encrypted backup restores to a clean environment and mail tests pass after restore.
11. FORTRESS security review and owner acceptance are recorded.

## Safe next execution sequence

1. Complete the P0 runtime and domain-authority gates.
2. Harden and test the bridge.
3. Reconcile the canonical Stalwart deployment and hostname contract.
4. Connect the live control-centre API.
5. Run isolated end-to-end acceptance on one authorised domain.
6. Only after all evidence passes, request owner approval for production MX cutover and mailbox migration.

## Claims policy

Until the acceptance evidence is attached, use only:
- "IZAKHONO MAIL source implementation exists"
- "runtime activation pending"
- "mailbox status pending verification"

Do not claim "hosted", "live", "delivering", "secure", "unlimited", or "production-ready" without evidence.
