# IZAKHONO EDGE — Deployment and acceptance gates

## Build gate
- Node 22 syntax check.
- Automated route, wildcard, path-routing, body-limit, unknown-host, rate-limit and cache-auth tests.
- Docker image builds from the owned repository source.
- HOST Compose configuration validates and has no service dependency cycle.

## Pre-production gate
- A verified IZAKHONO-owned runtime target and private network are available.
- EDGE admin token and explicit route table are provisioned through the secrets process.
- Every route maps to a verified tenant/domain and a private origin.
- Caddy TLS issuance, renewal and on-demand domain authorization are verified.
- DNS delegation and public A/AAAA records resolve to the intended ingress.
- Backup and restore of control-plane state and DNS configuration are tested.
- Request limits, rate limits, cache behaviour and failure/rollback are exercised.

## Production gate
- Public HTTPS smoke tests return intended content.
- Cross-tenant host routing tests demonstrate isolation.
- Unknown hosts are denied.
- Contact, authentication and payment webhooks preserve required headers/cookies and request bodies.
- Origin outage returns a controlled 502/504 and does not leak upstream internals.
- Logs, metrics, alerts and incident response are active.
- Rollback to the prior verified ingress is demonstrated.

## Rollback
1. Restore the prior Caddy configuration from the deployment snapshot.
2. Revert the EDGE gateway route in the HOST Compose deployment.
3. Redeploy the last known-good HOST ingress.
4. Verify HTTPS, health and application content.
5. Preserve failed deployment evidence and audit events.

A passing CI workflow does not satisfy pre-production or production gates.
