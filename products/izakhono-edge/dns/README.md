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

`zone-contract.mjs` validates and verifies Ed25519-signed tenant-scoped zone revisions. Every signed bundle must include the timestamp and ID of a verified, single-use EDGE TXT ownership challenge. `zone-revision-service.mjs` stores tenant records, builds the immutable bundle from verified control-plane state, asks the FORTRESS signing adapter to sign it, verifies the returned envelope, and persists the signed revision. `zone-publisher.mjs` verifies the signature, enforces monotonic revision and 32-bit SOA serial, and writes immutable versioned zone artifacts plus an atomic current manifest. The private signing key is not held by EDGE.


`knot-activation.mjs` is the rollback-safe local authority adapter. It registers a zone in Knot's persistent configuration when required, binds it to the expected zone-file path, writes the signed zone, runs `knotc zone-check`, reloads the zone, then requires an authoritative SOA response with the exact signed serial. On failure it restores the previous zone file and removes a newly created zone registration where possible.

`authority-server.mjs` exposes the private, bearer-authenticated `/v1/zones/activate` endpoint. It constrains zone-file paths, verifies the configured Ed25519 public key through the activation adapter, invokes Knot, and records activation evidence. The HOST control-plane facade exposes record replacement, signed revision creation, private agent submission, and append-only activation evidence. The `dns/authority.Dockerfile` image packages Knot DNS, `knotc`, `kdig` and the Node authority agent. HOST Compose exposes this as the optional `dns-authority` profile; it is not started by the normal HOST profile. The local CoreDNS fixture is separately isolated behind the `local-dns` profile.

The agent's success result is explicitly local-only; it does not claim secondary nameserver or public recursive-resolver verification. The separate `products/izakhono-dns/bootstrap` BIND host bootstrap remains part of the existing IZAKHONO DNS product. It is not counted as a synchronized secondary until authenticated TSIG AXFR/IXFR, external reachability and matching SOA evidence are tested. Knot dynamic configuration is managed using its documented configuration transactions (`conf-begin`, `conf-set`, `conf-commit`), and authoritative responses are checked using `kdig` AA/SOA evidence. See the [Knot DNS documentation](https://www.knot-dns.cz/docs/latest/singlehtml/) for the control interface and dynamic configuration behavior.
