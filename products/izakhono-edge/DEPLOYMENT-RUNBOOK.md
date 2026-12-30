# IZAKHONO EDGE — Deployment runbook

This is the controlled path from the current source implementation to a verified production deployment. It is intentionally fail-closed.

## 1. Pre-deployment prerequisites

- A verified IZAKHONO-owned runtime target and private HOST network.
- A registered IZAKHONO authority domain, with ns1 and ns2 provisioned on independent networks/regions and stable public IPv4/IPv6 addresses.
- Public UDP and TCP 53 reachability to both authoritative servers.
- TLS contact address and Caddy on-demand admission policy.
- FORTRESS/KMS-managed Ed25519 signing key. The private key must never be copied into HOST environment files or repository secrets.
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
docker build -f products/izakhono-edge/gateway/Dockerfile -t izakhono-edge-gateway products/izakhono-edge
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

1. Verify tenant ownership by the EDGE TXT challenge.
2. Produce a signed zone revision with monotonic revision and SOA serial.
3. Render and validate the Knot zone file.
4. Run the rollback-safe local Knot activation adapter.
5. Verify the exact SOA serial from the primary authoritative server.
6. Verify the same SOA/NS and intended records from the independent secondary.
7. Verify public recursive resolvers over both UDP and TCP.
8. Only then mark DNS live and allow owner-approved traffic cutover.

A local Knot activation is not proof of two-server public DNS availability.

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

Source implementation and automated test definitions are present. Production activation remains blocked until final CI completes, an owned runtime target is verified, FORTRESS key custody is connected, two independent authoritative DNS networks are available, and external DNS/TLS acceptance evidence is recorded. No deployment is implied by this runbook.
