# NODE01 runtime-provider adapter

## Identity boundary

- `logicalNodeId` is always `NODE01` for this software identity.
- `identityType` is `software-runtime`.
- Provider resource IDs and locators identify a separate, replaceable execution environment.
- A provider resource must never be named or treated as NODE01.
- A binding is production-eligible only after a recent, independently verified provider observation.

## Provider contract

A provider adapter implements:
- `provision({ logicalNodeId, profile })`
- `inspect(resourceId)`

A real provider adapter must be explicitly configured. Provisioning a non-mock provider is blocked unless the caller supplies an explicit owner-approval signal. No provider credentials are stored in the binding record.

The included mock adapter is for contract tests only. It always reports a simulated, unreachable, unverified resource. It cannot produce production eligibility.

## Fail-closed promotion

The adapter rejects missing provider configuration, conflated logical and resource identities, unverified runtime bindings and stale verification. Software package tests do not count as live compute, public network, DNS, TLS, storage durability or customer-acceptance evidence.

## Commands

- `npm run node-runtime-adapter:test`
- `npm run software-node:test`

Do not mark NODE01 hosting live until a separately managed runtime provider is configured, its resource binding is approved and reachable, and the IZAKHONO HOST production acceptance gates pass.
