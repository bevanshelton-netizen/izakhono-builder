# IZAKHONO Internet Universe — .iz Namespace v1

## Decision

The canonical internal suffix for the IZAKHONO Internet Universe is `.iz`.

This is an IZAKHONO-controlled private/overlay namespace, not a claim of public ICANN/IANA delegation. Current ICANN policy does not permit two-character ASCII strings as ordinary gTLD applications; all two-character ASCII codes are reserved for country-code assignment. The `.iz` namespace must therefore be operated as a private DNS namespace with a compatible access layer.

## Naming model

Canonical internal service identities:

- `yhvhgospeltv.iz` — independent YHVH Gospel TV platform
- `kora.iz` — independent KORA platform
- `command.iz` — IZAKHONO Command Centre
- `studio.iz` — IZAKHONO Studio
- `bank.iz` — IZAKHONO Bank platform
- `fortress.iz` — SHELTON FORTRESS
- `edubuild.iz` — Edu-Build platform
- `nextradefinx.iz` — NexTradeFinX

These are reserved identities, not live application endpoints. The DNS zone publishes TXT reservation metadata only. No A/AAAA records are published until the destination runtime is known and verified.

## Architecture

```
IZAKHONO device / service
        |
        v
IZAKHONO access layer
(private DNS profile / managed VPN / future DoH client)
        |
        v
IZAKHONO CoreDNS resolver
        |
        +--> authoritative .iz zone
        |      +--> yhvhgospeltv.iz
        |      +--> kora.iz
        |      +--> command.iz
        |      +--> studio.iz
        |      +--> bank.iz
        |      +--> fortress.iz
        |      +--> edubuild.iz
        |      +--> nextradefinx.iz
        |
        +--> existing .izakhono internal service zone
        |
        +--> controlled forwarding for public DNS names
```

## Device access

A device must use an IZAKHONO-managed resolver to resolve `.iz` names. The resolver must not be exposed as an unrestricted public recursive DNS service. Initial runtime binds to loopback only. A later access layer may use a private VPN and/or authenticated DNS-over-HTTPS endpoint on a verified IZAKHONO-owned runtime.

## Public access and interoperability

Ordinary public DNS resolvers will not resolve this private namespace. Public-facing services must have a separately verified public bridge/domain until an approved standards-based public delegation path exists. The bridge must preserve the internal `.iz` identity and must not transfer ownership of the namespace to the bridge provider.

## Registration lifecycle

1. `reserved` — identity allocated in IZAKHONO registry; TXT metadata only.
2. `configured` — service owner and intended runtime recorded; no public claim.
3. `active` — endpoint is deployed, health-checked, TLS-verified where applicable, and only then receives routable DNS records.
4. `suspended` — routing withdrawn while audit and ownership records remain.

## Security and governance

- IZAKHONO owns namespace policy, registration records and resolver configuration.
- Each platform remains a separate tenant with isolated identity, data, access and operations.
- No shared customer accounts or databases are implied by common naming.
- No DNS record may point to a guessed, placeholder or unverified address.
- Zone changes require validation, audit evidence, backup and rollback.
- Public recursive DNS exposure is prohibited.
- The `.izt` suffix remains accepted only as a legacy test fixture; new identities use `.iz`.

## Acceptance gates

- Registry accepts `yhvhgospeltv.iz` and rejects non-private suffixes.
- Legacy `.izt` tests remain valid during migration.
- CoreDNS loads both `.iz` and `.izakhono` zones.
- Validator confirms all eight reserved identities and both zone declarations.
- Resolver runs on an approved IZAKHONO node and answers direct queries.
- A managed client profile resolves `.iz` on participating devices.
- No service is labelled live until its real endpoint and application flow are verified.

## Current state

Repository implementation is being staged on a feature branch. The resolver has not been activated on an online IZAKHONO node, and no public delegation or external access client is live.
