# Private DNS + HOST Overlay Integration Contract

## Purpose

Define the safe integration boundary between the HOST service-endpoint allocation inventory and the private `.iz` / `.izakhono` WireGuard resolver. This is a source-level integration contract only. It does not provision a host, allocate an endpoint, create peer credentials, expose DNS publicly, or activate a VPN.

## Ownership and namespace boundaries

- IZAKHONO HOST owns the authoritative service-endpoint inventory and allocation evidence for `izakhono` service names.
- The `.iz` and `.izakhono` suffixes remain private overlay namespaces. They are not public Internet TLDs and must not be submitted for public registrar delegation.
- Public customer-domain authoritative DNS remains a separate HOST control-plane/runtime concern. Do not route public customer zones through the private overlay authority.
- NODE01 is the software-defined IZAKHONO platform identity. An execution host is a separately identified runtime substrate and must never be inferred from the NODE01 name.
- A registry reservation, TXT marker, service catalogue entry, or successful configuration check is not an endpoint allocation or proof of service reachability.

## DNS data contract

1. `service-endpoints.json` is the sole source of truth for HOST service A-record allocations in the `izakhono` zone.
2. A service may produce an A record only when its inventory entry is `allocationStatus: "verified"` and carries a private IPv4 address, execution-host ID, service ID, evidence reference, and verification timestamp.
3. `unallocated` entries must retain null endpoint and evidence fields and must not produce A/AAAA records.
4. TXT reservation records used by the private namespace registry are reservation metadata only. They must not be translated into A/AAAA records or treated as HOST allocation evidence.
5. The `ns1.izakhono.` NS identity does not make the nameserver reachable. The private authority is endpoint-ready only when the `ns1` service itself has a verified allocation and the overlay runtime accepts the configured address.
6. No AAAA record may be generated until an IPv6 allocation model, address validation, and equivalent evidence contract are implemented.
7. The generated zone must be reproducible from the inventory; CI must fail if the checked-in zone differs.

## Resolver topology

### Standalone local validation

- The standalone CoreDNS resolver remains bound to `127.0.0.1:5353` on UDP and TCP.
- It is for local validation only and must not be published on a public interface.

### Private overlay runtime

- An approved WireGuard runtime publishes only its configured UDP listener.
- CoreDNS answers the private `.iz` and `.izakhono` zones on the WireGuard interface/address.
- Private-zone service records are sourced from the HOST allocation inventory through a controlled, reproducible configuration build.
- CoreDNS forwards non-private queries to Unbound over the private container/network namespace.
- Unbound performs recursive DNSSEC validation and remains loopback-bound inside that namespace; it must not be published as a public resolver.
- Do not publish DNS UDP/TCP 53 on the execution host for this private overlay design.
- The private overlay DNS address (currently documented as `10.77.0.1`) is a proposed network address until an approved runtime confirms the interface and route. It is not a public endpoint or an allocated HOST service address.

## Required integration behavior

- The build pipeline must consume the HOST inventory without changing its ownership or inventing allocations.
- Reserved registry names with no HOST allocation remain reserved/unresolved; clients must receive no fabricated service address.
- Missing or invalid `ns1` allocation keeps private authority readiness false.
- Missing allocations for any service keep full service-resolution readiness false; a future partial-readiness model must be explicitly specified rather than silently weakening this gate.
- Public DNS recursion must remain separate from private-zone authority. DNSSEC validation of public answers does not constitute proof that private service endpoints are reachable.
- Host IDs and service IDs must refer to an independently inventoried, approved execution runtime; free-form labels alone are not acceptance evidence.

## Acceptance gates before activation

1. Identify and approve the execution host and its owner-controlled inventory record.
2. Verify host identity, OS/runtime baseline, stable network configuration, firewall policy, monitoring, backup and recovery.
3. Allocate the WireGuard overlay subnet and confirm no route overlap with connected client networks.
4. Verify WireGuard keys, peer identity, least-privilege AllowedIPs, rotation, revocation, secure profile delivery and recovery.
5. From a separate network, prove a real WireGuard handshake and inspect the effective routes.
6. Query both private suffixes through the tunnel and verify reserved names do not resolve to fabricated addresses.
7. Verify each allocated service address is reachable on its intended protocol/port from an authorised peer and denied from unauthorised networks.
8. Verify public DNSSEC recursion through Unbound, including a deliberately invalid DNSSEC test domain that must fail validation.
9. Restart the resolver and host runtime; verify trust-anchor persistence, zone consistency and service reachability.
10. Record sanitized test evidence with exact host, service, release, time, source network and result; have an independent observer verify it.
11. Complete security review and obtain separate owner release approval.

## Explicitly not authorised by this document

- VM purchase, provider activation, paid infrastructure, or hardware acquisition.
- Creation, export, or delivery of WireGuard private keys or peer profiles.
- Public DNS delegation, registrar changes, public port-53 exposure, MX changes, or customer-domain cutover.
- Production database migrations, secret changes, service credentials, or billing changes.
- Merging divergent branches, deploying, or declaring the private namespace live.

## Current source posture

This contract accompanies the HOST allocation-gate branch. The inventory currently has zero verified service allocations. The private authority endpoint is therefore pending, and no service A records are generated. The separate private namespace/WireGuard implementation remains an unmerged draft and has not demonstrated a real tunnel handshake or runtime acceptance. Branch integration must wait until repository divergence and preview/deployment-rate-limit risks are resolved.
