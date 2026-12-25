# IZAKHONO HOST Activation Director v1

## Purpose

The Activation Director is the deterministic operating gate between the HOST source code and a production hosting service. It evaluates a separately identified execution host, release identity, FORTRESS owner authority, infrastructure capacity, security, recovery, runtime health, public DNS, TLS and customer content.

It is an IZAKHONO-owned software component. NODE01 remains a logical software identity. A physical or virtual execution host is a separate resource and must have its own verified identity.

## NODE01 identity contract

The Activation Director follows the system-wide NODE01 identity standard:

- `node.id = NODE01`
- `node.identity_type = software-runtime`
- The execution host is a separate, replaceable infrastructure resource.
- Legacy labels such as `software`, `physical`, `server` or `vm` are not accepted as NODE01 identity types.

## What it does

- Evaluates a machine-readable activation packet against a fixed production web-hosting policy.
- Rejects missing, stale, self-reported, mismatched or replayed evidence.
- Binds every acceptance record to NODE01, the exact execution-host ID and immutable SHA-256 release digest.
- Requires FORTRESS owner approval scoped to the exact execution host.
- Requires a separate FORTRESS approval and explicit ZAR cost approval before any external capacity can qualify.
- Produces a deterministic plan-only action list and blockers.
- Keeps DNS changes, provisioning, purchases and production promotion outside the evaluator.

## Production web-hosting profile

Minimum first production execution-host envelope:

- 8 vCPU
- 16 GiB RAM
- 250 GiB persistent storage
- static public IPv4
- Docker Engine and Compose
- persistent storage
- controllable firewall/security groups

This is a minimum single-host production footprint, not high availability. A separate DNS secondary and off-host backup failure domain remain required before sovereign DNS and full resilience claims.

## Evidence contract

Every evidence item must include:

- `verified: true` and `independent: true`;
- unique `evidence_id` and a named `source` (operator self-report is rejected);
- `observed_at` no older than 24 hours;
- exact `subject.node_id = NODE01`;
- exact `subject.execution_host_id`;
- exact `subject.release_digest = sha256:<64 hex>`.

Required evidence keys: `source_ci`, `host_ownership`, `host_preflight`, `security_baseline`, `backup_restore`, `runtime_health`, `public_dns`, `tls`, and `content`.

The Director validates evidence shape and binding. It does not manufacture evidence or replace the independent observer that collected it. FORTRESS must provide cryptographically verified approval metadata to the trusted caller; a JSON field supplied by an untrusted client is not a signature.

**Important:** even a complete evidence packet only becomes eligible for trusted final review. This module always returns `public_live: false` and `promotion_authorized: false`. A separate trusted FORTRESS verifier and release authority must cryptographically validate the underlying receipts and authorize promotion. This evaluator cannot declare a service LIVE.

## CLI

From the repository root:

```bash
node products/izakhono-host/runtime/activation/activation-director.mjs plan /secure/path/activation-input.json
node products/izakhono-host/runtime/activation/activation-director.mjs evaluate /secure/path/activation-input.json
```

The input packet may contain identifiers and evidence metadata only. Never put passwords, API keys, private keys, tokens or raw credentials in it.

- `plan` always returns a plan-only decision.
- `evaluate` exits non-zero while any blocker remains.
- Neither command provisions infrastructure, runs shell commands, buys capacity, changes DNS, exposes ports or promotes a release.

## Operating sequence

1. Reconcile the canonical HOST release and CI evidence.
2. Identify an existing IZAKHONO-controlled execution host. Inspect it read-only first.
3. Verify ownership, administrative authority, region, capacity, public addressing and network policy.
4. Obtain scoped FORTRESS approval for privileged host actions.
5. If no owned execution resource can meet the profile, compare reversible external capacity; require a separate FORTRESS approval and written monthly ZAR cost approval before provisioning.
6. Run host hardening, runtime deployment, backup/restore and service-health checks in staging.
7. Verify DNS, HTTPS and expected content from independent external observers.
8. Have the trusted FORTRESS verifier validate receipts and authorize promotion of the exact immutable release.

## Current environment boundary

The repository and CI can validate this software. They cannot prove that an execution environment exists, that provider credentials are connected, or that public hosting is operational. No host, provider, DNS or billing action is performed by this module.
