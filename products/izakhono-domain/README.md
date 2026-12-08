# IZAKHONO DOMAIN RUNTIME

This package defines the private `izakhono` naming root with CoreDNS. It is a private service-discovery namespace, not a publicly delegatable top-level domain.

## HOST endpoint allocation is authoritative

`service-endpoints.json` is the controlled inventory for private service names. New services begin as `unallocated` with no address. The zone generator emits an A record only when an allocation is explicitly marked `verified` and includes:
- a valid IPv4 address;
- an immutable execution-host reference;
- a HOST service identity;
- an acceptance-evidence reference; and
- a verification timestamp.

These fields record an allocation attestation; they do not independently prove reachability. Runtime acceptance still requires DNS queries from the authorised private network to the actual service endpoint.

Never add service A records directly to `coredns/izakhono.db`.

## Generate and validate

From the repository root:

```bash
node products/izakhono-domain/build-private-zone.mjs
node products/izakhono-domain/build-private-zone.mjs --check
node products/izakhono-domain/validate-domain.mjs
node --test products/izakhono-domain/validate-domain.test.mjs
```

The checked-in zone is generated from the inventory. The validator rejects stale zones, invalid addresses, incomplete allocation evidence and records for unallocated services.

## Local resolver

The standalone Compose configuration binds DNS to `127.0.0.1:5353`; it is not a public DNS service.

```bash
docker compose up -d resolver
dig @127.0.0.1 -p 5353 mail.izakhono A
```

An unallocated service intentionally returns no A record. This is safer than advertising an invented or unassigned address.

## Runtime and namespace boundaries

The current standalone resolver is a local validation runtime. It is not yet integrated with the WireGuard private overlay and is not a public authoritative deployment. The private `.iz` / `.izakhono` overlay and HOST public authoritative DNS remain separate capabilities with separate acceptance gates.

Before production use, bind the resolver to an approved HOST execution environment and authorised VPN network, verify actual WireGuard handshakes and DNS queries, test restart persistence, and record independent acceptance evidence. Public DNS delegation, DNSSEC and secondary-node acceptance are separate HOST work.
