# IZAKHONO EDGE — Initial Contract Test

Run the dependency-free contract suite with Node.js 20 or later:

```sh
node --test products/izakhono-edge/src/*.test.mjs
```

The suite verifies:

- stable canonical JSON and deterministic configuration digest;
- tenant-zone hostname containment;
- HTTPS-only origin URLs;
- duplicate route rejection;
- Ed25519 signing and verification;
- atomic configuration publication, monotonic revisions, replay rejection and concurrent-writer exclusion;
- tamper detection;
- fail-closed rejection of invalid configuration.

This is a software contract test only. It does not prove a running gateway, public DNS, TLS issuance, WAF effectiveness, network capacity or production deployment.
