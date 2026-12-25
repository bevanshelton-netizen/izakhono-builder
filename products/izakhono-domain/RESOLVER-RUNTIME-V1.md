# IZAKHONO DOMAIN RESOLVER — Runtime Contract

CoreDNS serves the private .iz and .izakhono zones on the WireGuard interface. It forwards public DNS names to local Unbound. Unbound performs recursive DNSSEC validation using root hints and a persistent trust anchor.

The standalone test resolver binds only to 127.0.0.1:5353 and is not a public DNS service.

Configuration validation does not prove runtime availability. Runtime acceptance requires external WireGuard handshake, private-zone queries through the tunnel, public DNSSEC validation, and restart persistence on an approved execution host.

The .iz and .izakhono suffixes are private namespace identities, not public DNS TLDs. Public customer domains remain under the separate IZAKHONO HOST authoritative DNS plane.
