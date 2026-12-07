# IZAKHONO NAV — Runtime-Neutral Release Verification

## Purpose

This checklist separates software identity, release packaging, runtime execution and production acceptance. NODE01 is a logical software/control-plane identity; it is not a required physical host or GitHub runner.

## Release package

1. Select an exact commit already present on `main`.
2. Dispatch `IZAKHONO NAV Runtime-Neutral Release Package` with that SHA.
3. Enter `PACKAGE` to authorize packaging only.
4. Confirm NAV engine tests pass and the OCI image builds.
5. Retain the image archive and SHA-256 checksum as immutable release evidence.

## Runtime binding — still required

1. Select an approved IZAKHONO Runtime Fabric execution target.
2. Record its owner, region, service identity, network boundary and operational responsibility.
3. Deploy the exact image digest using that target's approved deployment adapter.
4. Bind the engine's real router, search and tile dependencies.
5. Verify engine identity, release ID, readiness and end-to-end route/search/tile behavior.
6. Verify public HTTPS and data/privacy controls.
7. If a second target is configured, test controlled failover and recovery.

## Completion rule

A successful package build is **PACKAGE VERIFIED**, not LIVE. NAV becomes OWNED LIVE VERIFIED or FABRIC LIVE VERIFIED only after the selected runtime reports the expected release and all required health, routing, search, tile and public-edge checks pass.

## Safety boundary

The packaging workflow runs on a temporary GitHub-hosted CI runner and does not deploy. No physical NODE01 runner is required. Production deployment, DNS changes, paid infrastructure, external resilience providers and credentials remain outside this workflow and require an explicitly approved runtime binding and authorization.
