# IZAKHONO DOMAIN RESOLVER™ — V1

## Status

Repository-controlled CoreDNS configuration and allocation-gated private zone generation. Runtime activation is evidence-gated and requires an approved IZAKHONO execution host. NODE01 remains the software-defined platform role, not the physical execution host.

## Resolver role

CoreDNS serves the private `izakhono` service-discovery zone. HOST service allocations are the only permitted source of service endpoint addresses. The resolver is not a public DNS authority and does not create public delegation.

## Resolution model

```text
Authorised IZAKHONO private client
        |
        v
Private overlay resolver (integration pending)
        |
        +-- izakhono private zone
        |      +-- mail / webmail / smtp / imap
        |      +-- identity / cloud / pay
        |      +-- nav / voice
        |
        +-- controlled public recursion for external names
```

## Allocation contract

1. `service-endpoints.json` records each service's allocation state.
2. A service begins `unallocated` and has no address.
3. A service A record is generated only from a verified allocation containing IPv4, execution-host ID, HOST service ID, evidence reference and timestamp.
4. `coredns/izakhono.db` is generated output; do not edit it manually.
5. A recorded allocation is not proof of live reachability. Runtime DNS and service connectivity tests remain mandatory.
6. No guessed, sample or placeholder address may be used as a production endpoint.

## Validation

From the repository root:

```bash
node products/izakhono-domain/build-private-zone.mjs --check
node products/izakhono-domain/validate-domain.mjs
node --test products/izakhono-domain/validate-domain.test.mjs
```

A successful result proves inventory/zone consistency and configuration structure only. It does not prove a live resolver, WireGuard handshake, DNSSEC validation, public delegation or service reachability.

## Runtime acceptance

Before runtime-ready status:
- integrate CoreDNS into the authorised private overlay without publishing public DNS port 53;
- verify WireGuard peer handshake and client DNS configuration;
- query allocated private service names through the tunnel;
- confirm each returned address is reachable and maps to the intended HOST service;
- test TCP and UDP DNS, resolver restart and persistent state;
- verify public recursion is controlled and not exposed as an open resolver;
- retain test output and execution-host identity as acceptance evidence.

## Public interoperability

The private `izakhono` namespace (and the separate private `.iz` overlay design) is not publicly delegated. HOST public authoritative DNS, DNSSEC signing, independent secondary capacity and registrar delegation are separate workstreams. The canonical internal identity remains `bevan@izakhono`.
