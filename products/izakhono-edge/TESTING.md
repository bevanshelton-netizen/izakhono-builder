# IZAKHONO EDGE — Contract Tests

Run the dependency-free contract suite with Node.js 20 or later:

```sh
node --test products/izakhono-edge/src/*.test.mjs
```

The suite verifies:

- stable canonical JSON and deterministic configuration digest;
- tenant-zone hostname containment;
- HTTPS-only origin URLs and duplicate route rejection;
- Ed25519 signing and verification, including tamper detection;
- atomic signed-config publication, monotonic revisions, replay rejection and concurrent-writer exclusion;
- authenticated tenant context, transaction-local RLS context and role boundaries;
- pending-only zone and route creation with audit evidence;
- signed revision persistence, verified-zone and verified-route requirements, exact config matching and replay protection;
- DNS ownership challenge generation, token-hash-only persistence, expiry, replacement lifecycle, resolver failure, exact TXT proof and single-use verification;
- rejection of unauthorized roles and attempts to verify unowned or non-pending zones.

DNS ownership tests use an injected resolver adapter; they do not query public DNS or modify DNS records. The challenge API returns a TXT record for the domain owner to publish manually.

This is a software contract test only. It does not prove a running gateway, public DNS delegation, TLS issuance, WAF effectiveness, network capacity or production deployment.

- route verification requires verified zone ownership, an active WAF policy, a public-only HTTPS origin resolution result, and a currently issued certificate;
- route verification is role-gated, rechecks locked route/zone/policy state after origin inspection, records audit evidence and stops at `verified` without public activation.

The route-verification resolver is an injected trusted adapter. It must resolve the origin hostname using controlled DNS, return every address in the answer set, normalize DNS TXT/address records consistently, and must not follow redirects or issue HTTP requests. The service rejects private, loopback, link-local, reserved, documentation and non-global IPv6 answers. DNS resolution is performed outside the database transaction; the service then locks and rechecks the route, zone and policy before changing state. The certificate check is performed under the final transaction lock. Tests use deterministic injected resolver results and do not query public DNS, issue certificates, change gateway configuration or activate traffic.
