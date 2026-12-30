# IZAKHONO EDGE DNS

Native DNS zone compiler for the IZAKHONO authoritative DNS plane.

The renderer converts a validated, tenant-scoped zone revision into a deterministic Knot-compatible zone file. It emits SOA and NS records from the zone control record and supports A, AAAA, CNAME, MX, TXT, CAA and SRV records.

## Security and safety

- A zone must be a fully qualified domain name.
- At least two distinct authoritative nameservers are required in the generated zone.
- Record owners must remain inside the zone.
- Record types, TTLs, MX/CAA/SRV fields and target names are validated.
- TXT values are quoted and escaped.
- No DNS change is published by the renderer itself. It produces a candidate artifact for the signed configuration publisher and authoritative Knot deployment adapter.
- Public delegation remains blocked until both nameservers are independently reachable over UDP and TCP 53 and external resolver evidence passes.

## Deployment path

1. Verify zone ownership through the EDGE TXT challenge service.
2. Validate records and create an immutable signed zone revision.
3. Render a candidate zone file with this compiler.
4. Run Knot zone syntax/semantic validation.
5. Publish the file atomically to the configured authoritative DNS service.
6. Reload the zone and verify SOA/NS/record answers from both nameservers.
7. Verify from independent public recursive resolvers.
8. Only then mark DNS publication verified and allow an owner-approved traffic cutover.

A rendered zone file is not a live authoritative DNS service.


## Signed zone bundles

`zone-contract.mjs` validates and Ed25519-signs tenant-scoped zone revisions. `zone-publisher.mjs` verifies the signature, enforces monotonic revision and SOA serial, and writes immutable versioned zone artifacts plus an atomic current manifest. This stage renders a candidate only; the Knot activation adapter must separately validate/reload it and return authoritative DNS evidence.


`knot-activation.mjs` is the rollback-safe local authority adapter. It writes the signed zone, runs `knotc zone-check`, reloads the configured Knot zone, then requires an authoritative SOA response with the exact signed serial. On any failure it restores the previous zone file and reloads the previous version. Its success result is explicitly local-only; it does not claim secondary nameserver or public recursive-resolver verification.
