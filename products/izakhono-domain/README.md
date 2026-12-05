# IZAKHONO DOMAIN RUNTIME

This package runs two IZAKHONO-controlled private DNS zones with CoreDNS:

- `.iz` — the IZAKHONO Internet Universe private overlay namespace.
- `.izakhono` — the existing private IZAKHONO service-discovery namespace.

## Start

```bash
docker compose up -d resolver
```

## Validate configuration

```bash
node validate-domain.mjs
```

## Query the resolver

The default compose configuration binds DNS to `127.0.0.1:5353` so it is not accidentally exposed to the public Internet.

```bash
dig @127.0.0.1 -p 5353 yhvhgospeltv.iz TXT
dig @127.0.0.1 -p 5353 mail.izakhono A
```

## Namespace and service states

The initial `.iz` zone reserves service identities using TXT records. It deliberately does not publish guessed A/AAAA addresses. A service receives routable records only after its actual IZAKHONO runtime endpoint has been provisioned and verified.

Initial reserved names include:

- `yhvhgospeltv.iz`
- `kora.iz`
- `command.iz`
- `studio.iz`
- `bank.iz`
- `fortress.iz`
- `edubuild.iz`
- `nextradefinx.iz`

## Runtime boundary

A successful configuration validation is not proof that a resolver is running or reachable. The `.iz` namespace is private and will require an IZAKHONO-managed resolver profile, VPN/private network or compatible access client on each participating device.

The two-character `.iz` label is not eligible for normal public gTLD delegation under current ICANN rules. Do not advertise it as a universally resolvable public Internet suffix. Public-facing services will need a separately verified interoperable bridge while retaining their canonical `.iz` identities internally.

## Production activation

Before using this resolver as an IZAKHONO production dependency, run it on an approved IZAKHONO node, verify DNS queries, verify restart persistence, restrict network access, and record acceptance evidence. Never expose an unrestricted recursive resolver to the public Internet.
