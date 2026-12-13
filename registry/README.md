# IZAKHONO REGISTRY CORE

Zero-cost-first registry-grade core for IZAKHONO DOMAIN.

This package is TLD-agnostic. It can run a private/test namespace today and later connect to authoritative registry infrastructure through adapters. It does not claim public root-zone delegation or .co.za production authority.

## Core objects

- domain
- contact
- host
- registrar
- lifecycle state
- audit event
- idempotency record

## Control-plane capabilities

- Domain normalization and lifecycle transitions.
- Persistent D1 storage.
- Registrar persistence and active/suspended enforcement.
- Authenticated registrar creation.
- Authenticated domain creation with idempotency protection.
- Authenticated lifecycle transitions.
- EPP and RDAP protocol foundations.
- DNS provider abstraction.
- External registry adapter abstraction.

## IRO recovery status integration

The persistent registry worker exposes authenticated `GET /control-plane/status` and `POST /control-plane/recovery-status` endpoints. IRO diagnostics reports are schema-checked, cross-checked against their per-check outcomes, limited to 15 minutes of age, and stored in the `iro_recovery_status` D1 singleton record (migration `0032_iro_recovery_status.sql`). The portfolio control plane maps a fresh all-pass report to Backup & Recovery = `ready`; a failed or expired report maps to `blocked`; no report maps to `planned`. Diagnostics readiness never promotes the capability to `verified` and does not constitute proof of a completed production restore.

Both endpoints fail closed with HTTP 503 until `REGISTRY_TOKEN_SHA256` is configured and require bearer authentication. The report sender must use the same token-protected internal channel. Apply migration 0032 before using the endpoints. This integration does not provision object storage, create backups, or run a restore by itself.

## Authority boundary

A self-built registry does not automatically become a public TLD authority. Public .co.za service requires the applicable authoritative registry/registrar relationship and successful end-to-end transaction verification. A future IZAKHONO-controlled gTLD would additionally require the applicable ICANN/IANA process and root-zone delegation.

## Release gate

NO VERIFIED CAPABILITY → NO CUSTOMER PROMISE → NO SALE.

Do not advertise or sell public domain registration until authoritative registration, DNS provisioning, RDAP verification and customer handover have all been tested successfully.
