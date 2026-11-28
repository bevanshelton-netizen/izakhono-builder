# NODE01 — Software Identity and Execution Boundary

## Canonical definition

NODE01 is an IZAKHONO software identity/control-plane component. It is not a physical server, workstation, Linux host, Windows machine or mandatory GitHub Actions runner.

## Execution model

Software services associated with NODE01 may execute on approved IZAKHONO Runtime Fabric infrastructure. The execution target is a separately selected and configured resource; it must not be inferred from the NODE01 name.

## CI policy

NAV release packaging uses GitHub-hosted CI to run tests and build an immutable OCI image archive. This workflow does not deploy the image or provision infrastructure.

## Production binding

Before production activation, record and approve:
- the actual Runtime Fabric target and its owner;
- the deployment adapter/API supported by that target;
- the network route and TLS termination model;
- secret and credential custody;
- persistent storage and backup/restore behavior;
- the NAV engine URL and its `/api/health` identity/readiness evidence.

Do not register a self-hosted runner labelled `node01` merely because NODE01 is the software identity. Do not use host-local Docker deployment scripts unless an actual approved execution target explicitly supports that deployment model.

## Status

This document supersedes earlier instructions that described NODE01 as a Linux host or physical production runtime.
