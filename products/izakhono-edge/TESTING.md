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
