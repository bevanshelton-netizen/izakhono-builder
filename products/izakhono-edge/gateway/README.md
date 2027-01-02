# IZAKHONO EDGE — Gateway v1

IZAKHONO EDGE is the first native Layer-7 ingress and application-delivery component of IZAKHONO SUPER CLOUD. It is owned source code, runs inside the IZAKHONO HOST network, and does not require a Cloudflare account or API.

## What v1 implements

- Explicit hostname-to-origin routing; unknown hosts are denied with HTTP 421.
- Signed tenant host routing, with longest-match path routing for service-specific endpoints; unverified hosts fail closed.
- Streaming request-body size enforcement, request method allow-list, malformed-host and traversal-path rejection.
- Per-source request rate limiting; forwarded client-IP data is trusted only when Caddy supplies the private proxy-attestation secret.
- Fixed, configured upstreams only; request data cannot select an origin, preventing an open proxy / arbitrary-target SSRF path.
- Upstream timeout, safe hop-by-hop header filtering, and baseline browser security headers.
- Shared Valkey cache for eligible public static GET responses, with bounded in-process fallback; authenticated/cookie-bearing, private, no-store, set-cookie and Vary responses are not cached.
- Owner-authenticated global or tenant-scoped cache purge endpoint.
- Health and operational counters.

## Request flow

```text
Public DNS -> IZAKHONO authoritative DNS -> Caddy TLS ingress
           -> IZAKHONO EDGE gateway -> configured HOST / tenant service
```

Caddy remains the TLS termination and certificate automation layer in this first increment. The native EDGE gateway owns host routing, request controls, shared static response caching and origin isolation behind it. Caddy is not the application routing authority.

## Configuration

Set the following in the private HOST runtime environment (never commit populated secrets):

- `EDGE_ADMIN_TOKEN`: long random secret for cache purge.
- `EDGE_CONFIG_PUBLIC_KEY_B64`: base64-encoded Ed25519 public key.
- `EDGE_VALKEY_URL`: private self-hosted Valkey endpoint, default `redis://valkey:6379/0`. The private signing key remains in FORTRESS/KMS; only signed, revisioned tenant bundles are mounted into `/etc/izakhono-edge/configs`.
- `EDGE_ROUTES_JSON`: explicit host routing JSON. Example:

```json
{
  "izakhono.africa": {
    "upstream": "http://host-runtime:8080",
    "pathRoutes": [
      { "prefix": "/api/contact", "upstream": "http://contact-gateway:8090" }
    ]
  },
  "www.izakhono.africa": {
    "upstream": "http://host-runtime:8080",
    "pathRoutes": [
      { "prefix": "/api/contact", "upstream": "http://contact-gateway:8090" }
    ]
  }
}
```

- `EDGE_MAX_BODY_BYTES`: default 2 MiB.
- `EDGE_RATE_WINDOW_MS` / `EDGE_RATE_MAX`: default 240 requests per source per 60 seconds.
- `EDGE_UPSTREAM_TIMEOUT_MS`: default 15 seconds.
- `EDGE_CACHE_MAX_BYTES` / `EDGE_CACHE_MAX_ITEM_BYTES`: bounded shared Valkey cache with a bounded in-process fallback.

Tenant routes are loaded from signed bundles produced by the existing EDGE config-revision and config-publisher services. Each bundle is Ed25519-verified before its routes are admitted, and revisions cannot move backwards during a running process. Static infrastructure routes remain an explicit operator-only bootstrap map. A route's upstream must be an administrator-configured HTTPS origin without credentials, query or fragment. There is no user-controlled proxy destination. Add a host only after its domain ownership and tenant binding are verified by the control plane.

## Deployment integration

The HOST Compose stack builds this gateway from `products/izakhono-super-cloud/edge-gateway` and exposes it only on the private `izakhono` network. Caddy's normal HTTPS route forwards to `edge-gateway:8188`; the gateway then selects the configured origin. The dedicated contact path is routed through the gateway to the contact service.

Use the HOST deployment runbook and verify:
1. `/health` returns HTTP 200 through the public HTTPS ingress.
2. Known configured host routes return the expected origin content.
3. Unknown hostnames return 421.
4. The contact endpoint reaches the contact gateway.
5. Oversized requests return 413 and rate-limited requests return 429.
6. A cache purge requires the EDGE admin bearer token.
7. Caddy, EDGE, origin services and DNS are all healthy.

## Important boundaries

This is a functioning single-region application gateway foundation, not yet a global CDN or a network-scale DDoS scrubbing service. Its cache is process-local and is lost on restart; shared Valkey cache, cache invalidation events, origin shield, multi-region traffic steering, trusted-proxy client identity, automated WAF rule packs, authoritative public DNS control API, certificate lifecycle integration and volumetric DDoS mitigation are subsequent increments. Those require measured network capacity and deployment evidence.

Do not describe the platform as globally distributed, DDoS-proof, or production-live until the corresponding network, operational and external reachability tests pass.


Public static cache entries are stored in the self-hosted HOST Valkey service for cross-instance reuse. If Valkey is temporarily unavailable, the gateway falls back to its bounded local cache and increments a backend-error counter. Cache purge is owner-authenticated and supports tenant-scoped removal.\n\nThe built-in WAF baseline is deliberately conservative and is not a substitute for Coraza with a version-pinned OWASP Core Rule Set. Full CRS integration and a false-positive-reviewed attack corpus remain release gates.

Only explicitly configured platform hostnames are admitted by the static bootstrap table. Customer domains are admitted through verified, signed tenant configuration bundles; do not use a wildcard bootstrap route for customer traffic.
