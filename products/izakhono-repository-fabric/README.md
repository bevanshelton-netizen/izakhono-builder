# IZAKHONO Repository Fabric

IZAKHONO-owned source repository and immutable object storage platform.

This folder is the v1 contract layer. It is not yet a running Git server.

## Current files

- `src/contracts.ts`: stable repository identity, refs, object storage and metadata interfaces; slug/ref validation; content-addressed storage key; capacity-pressure behavior.
- `src/contracts.test.ts`: contract checks.

## Design

See [Repository Fabric architecture](../../docs/IZAKHONO-REPOSITORY-FABRIC-ARCHITECTURE.md).

## Planned implementation order

1. Implement object store adapter for the verified IZAKHONO-controlled storage pool.
2. Implement repository metadata and compare-and-swap refs.
3. Implement Git pack/object parser and writer; standard Git smart HTTP clone/fetch/push.
4. Add authentication, tenant isolation, audit and abuse protections.
5. Integrate CODE and Builder using a provider-neutral repository API.
6. Add LFS, replication, backup/restore, search, and package/artifact storage.

Do not configure this module as production storage until object durability, ref atomicity, access control, backup/restore and Git CLI conformance tests pass.
