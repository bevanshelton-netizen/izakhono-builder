# IZAKHONO R0 Cloud Foundation

**Operating mode:** ZERO-SPEND ONLY  
**Maximum authorised spend:** ZAR 0.00  
**Production VM status:** NOT PROVISIONED  
**Public traffic:** DISABLED  
**Payment processing:** DISABLED until the independent payment launch gates pass

This foundation records the no-payment operating rule and prepares a portable deployment path without creating cloud resources, subscriptions, paid integrations, DNS changes, or other billable services.

## Non-negotiable cost policy

- No paid VPS, cloud VM, managed database, object storage, CDN, domain, email service, monitoring service, marketplace add-on, or subscription may be created or activated.
- No free-trial credit may be treated as a permanent zero-cost production plan.
- No provider may be allowed to auto-upgrade, overrun a credit balance, or charge a stored payment method.
- A service is eligible only when its current terms and usage limits demonstrate that the required workload can remain at ZAR 0.00, without a payment method or paid fallback.
- If a provider requires a card, paid account, paid plan, minimum spend, or risk of automatic billing, it is not an R0 production dependency.
- GitHub Actions CI may be used within the account's existing free allowance; do not enable paid runners or increase usage limits.
- Never store provider credentials in Git or paste them into chat.

## Honest infrastructure boundary

A cloud VM is compute capacity supplied by a provider. This repository cannot create a genuinely free, persistent, production-grade VM by itself. SentinelX can enrol and manage a machine after it exists, but it is not a cloud compute provider.

The current SentinelX compute integrations support DigitalOcean and Hetzner. Their VM creation operation is billable and must not be called in R0 mode. Contabo provisioning is also billable and must not be run. The prior `plus8` Contabo profile is a historical candidate only; it is not an existing server or an approved purchase.

Therefore, **no production cloud machine is claimed to exist**. The R0 path is to prepare, test and preserve the portable release until a verifiably no-cost compute allocation is available. If none exists, production deployment remains blocked rather than silently incurring a charge.

## Current architecture

```text
Git repository (source of truth)
       |
       +-- CI: build + security + smoke tests (existing free allowance only)
       |
       +-- portable OCI image / Compose release
                  |
                  +-- future R0-verified compute allocation (not yet available)
                            |
                            +-- SentinelX agent (after host exists)
                            +-- hardened reverse proxy + TLS
                            +-- health checks / backups / rollback

IZAKHONO PAY frontend
       |
       +-- existing Supabase Merchant API / Auth / Postgres / Edge Functions
           (retained; no migration or additional project creation)
```

The self-hosted frontend implementation is already merged and its container CI passed on the PR head. That is source-code and CI verification, not a production deployment.

## R0 release gates

A candidate free resource must pass every gate before it can be used:

1. **Price:** provider documentation and account console show ZAR 0.00 recurring and one-time cost for the exact resource and required usage.
2. **Billing safety:** no card requirement, automatic upgrade, paid overage, or billable fallback.
3. **Persistence:** compute does not sleep, expire, or disappear in a way that breaks the required service.
4. **Capacity:** supported Linux OS, CPU, memory, disk, network and container runtime meet the workload's measured minimums.
5. **Ownership and portability:** source, deployment files, database exports, DNS configuration and backups remain exportable and under IZAKHONO control.
6. **Security:** SSH key access, firewall, patching, TLS, least privilege, encrypted secrets and recovery are feasible.
7. **Monitoring:** SentinelX can enrol the host without requiring a paid plan or extra host slot.
8. **Recovery:** backup and restore are tested, not merely configured.
9. **Approval:** user explicitly approves the named provider/resource after seeing the verified R0 evidence.

A free web/static hosting tier is not a cloud VM. It may be considered separately for a static frontend only if it passes the same R0 and portability checks; it must not be represented as the IZAKHONO server.

## Existing work retained

- `products/izakhono-pay/hosting/`: hardened, portable Nginx container for the homepage and merchant page.
- `.github/workflows/izakhono-pay-self-hosted-container.yml`: container build and smoke tests.
- `infra/contabo/`: provider-specific scripts and host configuration retained for portability, but paid provisioning is prohibited under this policy.
- `infra/runtime-fabric/`: logical node identity remains separate from physical/cloud host identity.
- Supabase remains the current payment backend. Do not migrate, create a second project, or alter payment secrets as part of this R0 hosting work.

## Operational commands (only after a host is independently available)

On a Linux host that has passed all R0 gates:

```bash
docker compose -f products/izakhono-pay/hosting/compose.yml config
docker compose -f products/izakhono-pay/hosting/compose.yml up -d --build
docker compose -f products/izakhono-pay/hosting/compose.yml ps
curl --fail http://127.0.0.1:8088/health
curl --fail http://127.0.0.1:8088/
```

Do not run these on a paid resource without separate approval. Do not expose public traffic or change DNS until TLS, browser/API, mobile, security, rollback and recovery tests pass.

## Current blocker and next action

There is no enrolled host and no connected zero-cost compute account. The next valid action is to identify an already-available, genuinely free compute allocation (for example, an existing provider entitlement that cannot incur charges), verify its terms and limits, and only then connect it. If the user has no such entitlement, remain in R0 preparation mode. Do not ask for payment details and do not provision a paid substitute.
