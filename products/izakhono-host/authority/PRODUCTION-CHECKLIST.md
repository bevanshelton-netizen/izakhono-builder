# IZAKHONO DNS Authority — Production Gate

## Current state

The software/control-plane foundation is built. Public authoritative service is **not live yet** because public DNS authority requires two independently reachable servers and registrar delegation.

## Required before first delegation

1. Register/confirm an IZAKHONO-owned authority domain (example: `dns.izakhono.africa`; use the actual registered domain).
2. Provision **ns1** and **ns2** on independent networks/regions with stable public IPv4 addresses and IPv6 where available.
3. Expose UDP **and** TCP port 53.
4. Start the existing HOST authority stack from this directory; it includes Knot and the private bearer-authenticated DNS activation agent.
5. Inject the FORTRESS public key and a separate long random agent token. Bind the agent only to the private management interface; never expose its HTTP port publicly.
6. Render signed zones from the HOST D1 DNS control plane and validate them with `knotc zone-check`/CI checks.
7. Configure authenticated TSIG transfer/NOTIFY to ns2 and verify matching SOA serials.
8. Verify direct SOA/NS answers from both nodes with recursion disabled.
9. Configure monitoring from independent public resolvers.
10. Configure registrar host/glue records for the authority nameservers where required.
11. Delegate `allegrovibez.com` to the IZAKHONO nameservers only after steps 1–10 pass.
12. Keep the previous DNS provider as a read-only fallback during stabilization.
13. Add DNSSEC after the unsigned delegation is stable and the DS/key-roll process is tested.

## Acceptance evidence

A domain can be marked `live` only when:

- both nameservers answer authoritatively over UDP and TCP 53;
- their SOA/NS data is consistent;
- public recursive resolvers return the expected NS records;
- the application resolves and serves valid TLS;
- the control plane stores the verification evidence and timestamp.

IANA's authoritative-server baseline requires at least two nameservers on different networks, public UDP/TCP 53 reachability, authoritative answers, consistency, and no open recursion. citeturn0search0

NIST's 2026 DNS deployment guidance also treats authoritative DNS integrity and DNSSEC as core enterprise security concerns. citeturn0search2turn0search10
