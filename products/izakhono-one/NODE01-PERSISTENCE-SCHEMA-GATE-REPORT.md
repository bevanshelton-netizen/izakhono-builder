# NODE01 Persistence Schema Verification — Gate Report

Status: BLOCKED FOR DATABASE IMPLEMENTATION — SOURCE INSPECTION ONLY  
Reviewed branch: `feature/node01-control-api-integration-2026-12-05`  
Reviewed commit: `04e37d45bb2eb32be0f2ceaf3cb4f7d401eb7a31`

## 1. Evidence reviewed

The repository currently contains:

- `products/izakhono-one/services/supabase-node-store.mjs`: REST adapter targets `node_registry` and `node_events` in the configured PostgREST schema (default `one`). It performs separate HTTP writes: node upsert, then event append.
- `products/izakhono-one/services/database-security.mjs`: declares the required backend-only access posture and requires RLS on `node_registry` and `node_events`, alongside other runtime tables.
- `products/izakhono-one/NODE-CONTROL-CONTRACT.md`: describes a future binding to `one.service_registry`, `one.service_runtime_state`, `one.service_events`, `one.runtime_events`, and `one.audit_events`.
- `products/izakhono-one/OWNED-NODE-CONTROL.md`: requires owner-controlled node identity, evidence, audit correlation and promotion gates.
- Repository SQL migrations and schema files visible at this commit were inspected. The checked-in migrations do not provide authoritative DDL, constraints, indexes, grants, RLS policies or RPC definitions for the `one.node_registry` / `one.node_events` tables, nor the alternative `one.service_*` tables named in the contract.

## 2. Findings

### F-01 — Persistence contract is inconsistent

The adapter writes to `one.node_registry` and `one.node_events`, while the node-control contract describes integration through `one.service_registry`, `one.service_runtime_state`, `one.service_events`, `one.runtime_events`, and `one.audit_events`.

The authoritative deployed schema was not available in the inspected repository sources. It is therefore not safe to assume either table family exists or that their columns match the adapter.

### F-02 — No atomic state-plus-audit operation

The current adapter issues independent PostgREST requests for node upsert and event append. A successful state write followed by a failed event write can leave an unaudited state mutation. The application reports this as a degraded failure, but it cannot roll back the first write.

### F-03 — No verified durable attestation storage

No checked-in DDL/RPC evidence establishes durable node public-key enrollment, key revocation, one-time challenge consumption, signed attestation evidence, or atomic readiness transition/audit persistence.

### F-04 — Runtime security posture cannot be certified from source alone

The repository security contract requires backend-only access and RLS, but source declarations are not proof that the deployed Supabase schema has those controls enabled and correctly scoped. No live database inspection was performed.

## 3. Required evidence before implementation

Obtain an owner-authorized, read-only schema inventory from the actual Supabase project, including:

- schema/table names and column definitions;
- primary/foreign/unique constraints and indexes;
- RLS enabled state and policy definitions;
- grants for anon, authenticated, service role and any custom roles;
- existing functions/RPC signatures, definitions and security-definer/search-path settings;
- migration history and deployed migration versions.

Do not expose row data, credentials, service-role keys, student information or application secrets in this inventory. Prefer metadata-only SQL against `information_schema`, `pg_catalog`, `pg_policies`, `pg_proc`, and migration history.

## 4. Target transaction contract

After the actual schema is confirmed and reviewed, implement a narrowly scoped backend-only transaction/RPC or transactional outbox that atomically:

1. validates and consumes a single-use, unexpired challenge;
2. records verified attestation evidence and its immutable digest;
3. updates node readiness/release state only when all evidence and policy gates pass;
4. appends an immutable audit record (or durable outbox record);
5. rejects replay and concurrent duplicate consumption.

The RPC must enforce authorization internally, validate all identifiers and state transitions, avoid caller-controlled trust flags, and use a fixed safe search path if security-definer is required. The browser/client roles must not execute this operation.

## 5. Decision

No migration, table, policy, function, RPC, or live database change is proposed in this report. The current implementation must remain fail-closed. Do not enable attestation, workload scheduling, or deployment verification until the deployed schema has been inspected, the persistence contract reconciled, and transaction tests pass against an isolated test database.

This is a source-level verification report, not proof of live database configuration or production readiness.
