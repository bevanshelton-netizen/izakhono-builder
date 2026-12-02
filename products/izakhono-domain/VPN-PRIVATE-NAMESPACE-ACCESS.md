# IZAKHONO .iz Private Access — WireGuard + CoreDNS + Unbound

## Purpose

Provide a private, secure access path for canonical .iz service names on approved IZAKHONO devices without publishing DNS recursion or exposing the DNS port publicly.

## Architecture

Device connects by WireGuard UDP 51820 to private tunnel 10.77.0.0/24.
CoreDNS at 10.77.0.1:53 serves authoritative .iz and .izakhono zones.
CoreDNS forwards public DNS queries to Unbound at 127.0.0.1:5335.
Unbound performs recursive resolution using root hints and a DNSSEC trust anchor.

## Security properties

- Only WireGuard UDP is published on the host.
- DNS UDP/TCP 53 is not published on the host.
- CoreDNS binds to the WireGuard interface address.
- Unbound listens only on loopback and permits the VPN subnet.
- Recursive access is refused outside loopback/VPN.
- WireGuard AllowedIPs is split-tunnel 10.77.0.0/24; it does not route all user traffic through the server.
- Client keys are generated on the approved host and kept out of Git.
- No public .iz A/AAAA service routes are created by this access layer.

## Required host-only environment

- WIREGUARD_IMAGE: reviewed, pinned image reference.
- UNBOUND_IMAGE: reviewed, pinned image reference.
- SERVER_PUBLIC_ENDPOINT: verified reachable public IP or hostname.
- IZ_PEERS: device peer names, default android.
- WG_LISTEN_PORT: UDP port, default 51820.

The host must have a stable public route and permit the selected UDP port. Do not invent an endpoint.

## Deployment gates

1. Approve and identify a real IZAKHONO execution host (NODE01 is software, not physical hardware).
2. Verify host OS, public endpoint, firewall and backup.
3. Review and pin WireGuard and Unbound image digests.
4. Refresh root hints from the official IANA root hints source.
5. Set host-only environment variables.
6. Start with docker compose -f docker-compose.vpn.yml up -d.
7. Verify WireGuard handshake from a separate network.
8. Verify yhvhgospeltv.iz TXT and mail.izakhono A queries over the tunnel.
9. Verify a public domain resolves recursively and DNSSEC validation works.
10. Verify restart persistence, key backup and revocation procedure.
11. Export peer profile securely to the owner device; never commit or email peer private keys.

## Activation state

This is a deployment configuration template, not a live VPN. No approved online server is currently connected, so no endpoint, key, peer profile, service address or production record has been generated. Do not start until the host and image references are verified.
