# IZAKHONO EDGE DNS engine

This directory contains the DNS zone contract, deterministic zone renderer, signed-bundle verifier/publisher and Knot activation adapter used by the existing **IZAKHONO HOST DNS Authority v1**.

**Control-plane ownership remains in IZAKHONO HOST.** Its existing D1 schema (dns_zones, dns_records, dns_delegations, dns_audit_events) and src/dns.ts are the customer/zone/record source of truth. This EDGE directory is the reusable zone compiler and authoritative activation engine; it must not create a second customer DNS database.

## Security and safety

- A zone must be a fully qualified canonical lowercase domain.
- At least two distinct authoritative nameservers are required in the generated zone.
- Record owners must remain inside the zone.
- Record types, TTLs, MX/CAA/SRV fields, address ranges and target names are validated.
- TXT values are quoted, escaped and split into DNS character strings.
- Every signed zone bundle must carry the verified ownership-challenge ID and timestamp supplied by the HOST control plane.
- SOA serials are positive 32-bit values and must advance monotonically.
- No change is considered public merely because a local zone file was rendered or loaded.

## Runtime and deployment

The actual authoritative runtime belongs to the existing HOST DNS Authority v1 directory:

- products/izakhono-host/authority/knot.conf
- products/izakhono-host/authority/docker-compose.yml
- products/izakhono-host/authority/Dockerfile

The HOST authority compose starts Knot and the private DNS activation agent. It is deployed separately from the application ingress stack because authoritative DNS has a different protocol and failure domain. The agent's administration endpoint is bearer-authenticated and should bind only to a private management interface. Do not expose port 8288 publicly.

The local CoreDNS fixture in the main HOST compose is for local development only; it is not the public authority.

## Signed zone and activation flow

1. HOST verifies domain ownership using its DNS TXT challenge workflow.
2. HOST reads the authoritative zone and record state from its existing D1 tables.
3. FORTRESS signs the canonical zone bundle with an Ed25519 key held outside HOST and EDGE.
4. The HOST publisher verifies the signature and submits the signed bundle to the private /v1/zones/activate endpoint.
5. knot-activation.mjs registers the zone in Knot's persistent configuration, binds it to the expected file path, writes the zone file, runs blocking Knot validation/reload and requires an authoritative SOA response with the exact signed serial.
6. If TSIG secondary settings are supplied, Knot sends NOTIFY and permits authenticated transfer to the configured secondary. The agent checks the secondary's authoritative SOA serial and reports that evidence separately.
7. HOST stores activation evidence in its existing DNS audit/delegation state. Parent registrar delegation and independent public recursive resolver checks remain separate gates.

authority-server.mjs serializes activation requests, rejects unauthenticated submissions, constrains zone-file paths and records activation audit evidence. A local primary success is not proof of a synchronized secondary or public delegation.

## Existing IZAKHONO DNS BIND bootstrap

products/izakhono-dns/bootstrap is preserved. Its BIND secondary installer now requires an out-of-band HMAC-SHA256 TSIG key. It can be used as an independent secondary for the Knot primary when the same key and secondary address are configured on both sides. It is not counted as synchronized until AXFR/IXFR and matching SOA evidence are verified.

## Remaining acceptance gates

- Wire HOST D1 ownership challenges and record revisions to the signed-bundle publisher.
- Connect the FORTRESS signer module to its running secret-injection boundary.
- Provision two materially independent authoritative networks and verify UDP/TCP 53 externally.
- Verify parent registrar delegation, public recursive resolvers, DNSSEC and application TLS.
- Complete rollback, failover, cache and WAF acceptance before owner-approved production traffic cutover.

See the [Knot DNS configuration documentation](https://www.knot-dns.cz/docs/latest/singlehtml/) for the documented TSIG, remote, notification and automatic ACL configuration model.
