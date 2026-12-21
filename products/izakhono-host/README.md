# IZAKHONO HOST v0.3

IZAKHONO HOST is the owned-first customer hosting control plane for domains, websites, SSL, DNS, email and billing.

## Domain & hosting control centre

The owner dashboard provides an authenticated domain portfolio, customer onboarding records, registrar/DNS/site/SSL status visibility, provisioning job controls and a latest-customer service view. Domain data is served by the owner-protected `/api/domains` endpoint. Dashboard data is rendered with DOM text nodes rather than injecting provider/customer values as HTML.

The dashboard does not itself purchase domains, change registrar ownership, or claim DNS/HTTPS/public-live status. Registrar operations remain gated until an authorised registrar partner adapter is configured. See `DOMAIN-REGISTRATION-AND-TRANSFER.md`.

## Production architecture

`IZAKHONO CODE → BUILDER → PROVISIONER → NODE01 software control plane → IZAKHONO WebStart Edge Runtime → persistent PostgreSQL site state → public site renderer`

The customer web runtime is owned by IZAKHONO. External services are bounded adapters and are not the runtime of record.

## Native runtime

`runtime/control-plane` is the native container runtime package for a future IZAKHONO-controlled execution substrate. The currently active online application-serving path is the IZAKHONO WebStart Edge Runtime:
- provisions a tenant site record;
- creates the site's persistent public document root;
- serves published site HTML by stable site slug through the IZAKHONO WebStart Edge Runtime;
- exposes `/health`;
- exposes `/api/tls/ask` for Caddy on-demand TLS admission;
- records acceptance evidence for HTTPS, DNS and content;
- persists site/deployment state on the owned data volume.

`docker-compose.owned.yml` supplies the owned-runtime baseline: native runtime, Caddy edge, CoreDNS, PostgreSQL, MinIO and Valkey.

## Logical node roles and execution hosts

`CLUSTER-NODE-ROLES.md` defines logical workload roles and the resilience model. Role names such as NODE01, NODE02 and NODE03 are software/orchestration identities; they are not physical servers or cloud instances.

A separate physical or virtual **execution host** supplies CPU, memory, storage and network capacity. The execution host must be identified, ownership/administrative authority verified, inspected and approved before activation. A logical node role is bound to a real execution host only through the documented Runtime Fabric/FORTRESS authorization and evidence process.

`NODE-PREFLIGHT.sh` is a read-only host suitability check. It must be run on the actual designated Linux execution host after its identity and authorization are established; it does not discover, create or enroll a server.

## Activation

No developer laptop or SentinelX-managed computer is required for the active WebStart Edge Runtime. The online runtime is deployed as server-side Edge Functions and scheduled software workers. A separate container execution fabric remains a future capacity expansion, not a prerequisite for website generation or slug-based publishing.

The container activation scripts below apply only when IZAKHONO explicitly provisions a separate container execution fabric; they are not a blocker for the current software runtime.

```bash
./NODE-PREFLIGHT.sh
```

Only after owner approval of the target, configuration, cost and change plan, run the activation script on that same execution host:

```bash
./NODE01-ACTIVATE.sh
```

The script name preserves the logical role label; its target is the separately approved execution host. For a first-time host this creates `.env` with generated secrets. Set `TLS_EMAIL` to the operational certificate address before public HTTPS activation. Never commit `.env`.

Activation starts workloads and is therefore not a read-only inspection step. Do not run it on an unidentified workstation, CI runner or production host without explicit approval.

## Recovery

- `backup-owned.sh` creates a verified SHA-256 runtime backup.
- `restore-owned.sh <backup.tar.gz>` performs a controlled state restore after explicit confirmation.
- `runtime/control-plane/smoke.mjs` is the native end-to-end smoke test used by CI.

## DNS and HTTPS

Caddy uses on-demand public TLS and asks the native runtime whether a hostname is provisioned before a certificate can be issued. Public DNS still requires the customer's A/AAAA records to reach the owned edge, and authoritative DNS delegation requires independent external resolver evidence.

CoreDNS is included as the owned authoritative-DNS baseline. Secondary DNS capacity should run in an independent network/failure domain before production delegation is considered complete.

## Security

No customer can execute arbitrary infrastructure commands from the browser. Provisioning is represented as typed jobs and provider adapters. Production secrets are server-side only.

## Status vocabulary

- `planned`
- `queued`
- `running`
- `verified`
- `failed`
- `paused`

A service is not marked live without current verification evidence.
