# IZAKHONO HOST v0.3

IZAKHONO HOST is the owned-first customer hosting control plane for domains, websites, SSL, DNS, email and billing.

## Production architecture

`IZAKHONO CODE → BUILDER → PROVISIONER → NODE01 logical software role → approved provider runtime binding → IZAKHONO DNS/Caddy/TLS → native site runtime`

The customer web runtime, orchestration contracts and platform state are owned by IZAKHONO. External execution suppliers are bounded, replaceable infrastructure adapters and are not the application platform of record.

## Native runtime

`runtime/control-plane`:
- provisions a tenant site record;
- creates the site's persistent public document root;
- serves static site content by customer hostname;
- exposes `/health`;
- exposes `/api/tls/ask` for Caddy on-demand TLS admission;
- records evidence for HTTPS, DNS and content acceptance;
- persists site/deployment state on the configured data volume.

`docker-compose.owned.yml` defines the owned-runtime service topology: native runtime, Caddy edge, CoreDNS, PostgreSQL, MinIO and Valkey.

## NODE01 and execution resources

NODE01 is a software identity, not a laptop or physical/virtual server. The owner's laptop is an owner-side software workspace and is not required to instantiate, operate or host NODE01.

A separately managed provider resource supplies execution capacity. Its identity and health are stored in a runtime binding, separate from NODE01. Replacing the provider resource must not change NODE01's identity or lose customer state.

The NODE01 runtime-provider adapter defines this boundary. Real provisioning is fail-closed until a provider adapter is configured and owner approval, cost/region limits, secret handling and recovery policy are satisfied.

## Activation and deployment

NODE01 activation is an orchestration workflow:
1. validate the release and software configuration;
2. resolve an approved provider adapter and resource policy;
3. provision/select a separate execution resource only after approval;
4. deploy immutable application/runtime artifacts;
5. verify service health, storage, network, TLS, backups and recovery;
6. collect acceptance evidence before promoting customer services to live.

Do not run infrastructure bootstrap scripts on the owner's laptop. Legacy shell scripts in this directory are execution-resource bootstrap utilities and must only be invoked by the approved deployment workflow against its selected provider resource.

## Recovery

- `backup-owned.sh` creates a SHA-256 runtime backup.
- `restore-owned.sh <backup.tar.gz>` performs a controlled state restore after explicit confirmation.
- `runtime/control-plane/smoke.mjs` is the native end-to-end smoke test used by CI.

## DNS and HTTPS

Caddy uses on-demand public TLS and asks the native runtime whether a hostname is provisioned before a certificate can be issued. Public DNS must route to the approved edge execution resource. Authoritative DNS delegation requires independent resolver evidence and secondary capacity in an independent failure domain.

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
