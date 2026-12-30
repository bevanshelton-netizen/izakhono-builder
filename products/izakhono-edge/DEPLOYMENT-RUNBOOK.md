# IZAKHONO EDGE — Deployment runbook

This is the controlled path from the current source implementation to a verified production deployment. It is intentionally fail-closed.

## 1. Pre-deployment prerequisites

- A verified IZAKHONO-owned runtime target and private HOST network.
- A registered IZAKHONO authority domain, with ns1 and ns2 provisioned on independent networks/regions and stable public IPv4/IPv6 addresses.
- Public UDP and TCP 53 reachability to both authoritative servers.
- TLS contact address and Caddy on-demand admission policy.
- FORTRESS secret-injected Ed25519 signing key. The current signer is process-local software key custody, not an HSM/KMS. The private key must never be copied into HOST environment files or repository secrets.
- A public Ed25519 key encoded as base64 for EDGE runtime verification.
- Long random EDGE admin and Caddy-to-EDGE attestation secrets stored in the approved secret store.
- Explicit platform host routes and signed tenant route bundles. No wildcard customer-domain route is permitted.

## 2. Build and test

From the repository root on the owned build runner:

```sh
node --check products/izakhono-edge/gateway/server.mjs
node --check products/izakhono-edge/gateway/waf-engine.mjs
node --check products/izakhono-edge/dns/zone-renderer.mjs
node --check products/izakhono-edge/dns/zone-contract.mjs
node --check products/izakhono-edge/dns/zone-publisher.mjs
node --check products/izakhono-edge/dns/knot-activation.mjs
node --test products/izakhono-edge/gateway/*.test.mjs products/izakhono-edge/dns/*.test.mjs
docker compose -f products/izakhono-host/docker-compose.owned.yml config
docker compose -f products/izakhono-host/authority/docker-compose.yml config
docker build -f products/izakhono-edge/gateway/Dockerfile -t izakhono-edge-gateway products/izakhono-edge
docker build -f products/izakhono-host/authority/Dockerfile -t izakhono-host-dns-authority .
```

All commands must pass on the exact release commit. Preserve the build logs and image digest.

## 3. Configure secrets and routes

Set these values through FORTRESS/approved runtime secret management:
- `EDGE_ADMIN_TOKEN`
- `EDGE_TRUSTED_PROXY_SECRET` (same value available only to Caddy and the private gateway)
- `EDGE_ROUTES_JSON` (explicit platform hostnames only)
- `EDGE_CONFIG_PUBLIC_KEY_B64`
- `EDGE_MAX_BODY_BYTES`, `EDGE_RATE_WINDOW_MS`, `EDGE_RATE_MAX`, `EDGE_UPSTREAM_TIMEOUT_MS`
- Caddy `TLS_EMAIL`

Mount verified signed tenant bundles read-only at `products/izakhono-host/edge/configs`. If any bundle signature or revision is invalid, EDGE must retain the last known-good route map and reject the new bundle.

## 4. Deploy in two stages

1. Start or update `edge-gateway` while the current Caddy ingress remains unchanged.
2. Verify gateway health, route allow-list, signed tenant count, WAF baseline, rate limiting, request limits, cache behavior and upstream health from the private network.
3. Only after the gateway passes, update Caddy to the EDGE upstream and verify TLS and host admission.
4. Preserve the prior Caddy configuration and previous image digest for immediate rollback.

Do not expose port 8188 publicly. Only the private HOST network and Caddy ingress should reach it.

## 5. Activate DNS separately

1. Provision `EDGE_DNS_ADMIN_TOKEN` and `EDGE_DNS_PUBLIC_KEY_B64` through FORTRESS; do not commit either value.
2. Start the existing HOST DNS Authority v1 deployment with `docker compose -f products/izakhono-host/authority/docker-compose.yml up -d --build knot dns-agent`.
3. Bind the agent only to a private management interface. Do not expose port 8288 publicly.
4. Use the existing HOST D1 DNS control plane as the source of truth for customers, zones, records, delegations and audit events. The D1 ownership-challenge and signed-revision publisher integration is still a required implementation gate.
5. If an independent ns2 is provisioned, inject `EDGE_DNS_SECONDARY_IP`, `EDGE_DNS_TSIG_KEY_NAME` and `EDGE_DNS_TSIG_SECRET_B64` through FORTRESS/secret injection. Install the existing IZAKHONO BIND secondary with the same TSIG key name and base64 secret; never commit the shared secret.
6. Submit only a signed zone bundle carrying the verified ownership-challenge ID and timestamp to the private `/v1/zones/activate` endpoint.
7. Confirm the rollback-safe local Knot activation result and exact SOA serial from the primary authoritative server.
8. If TSIG secondary settings are configured, require `externalSecondaryVerified=true` and the same SOA serial from ns2. Otherwise leave the secondary gate on hold.
9. Verify public recursive resolvers over both UDP and TCP and confirm registrar parent delegation.
10. Only then mark DNS live and allow owner-approved traffic cutover.

A local Knot activation is not proof of two-server public DNS availability. HOST's existing D1 DNS control plane remains canonical; do not create a second DNS customer/record database in EDGE.

## 6. Production acceptance

- Public HTTPS is valid and serves the expected application.
- Unknown hosts return 421; unverified tenant domains are not routed.
- WAF negative and positive corpora pass with reviewed false-positive behavior.
- Authenticated, cookie-bearing and private responses are never shared from cache.
- Cache purge is authenticated and produces an audit event.
- Origin failures return controlled 502/504 responses.
- Rate limiting identifies clients only through the private Caddy attestation.
- DNS primary and secondary are independently reachable and consistent.
- Monitoring, alerting, backup/restore and incident response are active.
- Rollback to the previous Caddy and gateway release is demonstrated.

## 7. Current status

Source implementation and automated test definitions are present. Production activation remains blocked until final CI completes, HOST's existing D1 ownership/revision publisher is connected to FORTRESS and the private authority agent, an owned runtime target is verified, two independent authoritative DNS networks are available, and external DNS/TLS acceptance evidence is recorded. No deployment is implied by this runbook.
