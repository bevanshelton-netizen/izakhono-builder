# IZAKHONO HOST CLOUD — Implementation Status

Last updated: 2026-12-08

## Implemented in this branch

- Provider-neutral product architecture and delivery roadmap.
- Compute provider adapter contract and normalized resource boundary.
- Server fleet reference architecture covering edge, control, identity, compute, data, DNS, network, storage, observability, CI and recovery roles.
- DNS/network architecture and proposed customer DNS API.
- Versioned API catalogue and security requirements.
- Platform service catalogue and default port exposure policy.
- In-memory mock compute provider and control-plane facade.
- Mock tests for cost approval, idempotency, tenant isolation, hidden provider locators, power operations and deletion confirmation.

## Not implemented / not connected

- Durable database persistence or production job queue.
- Customer or owner console screens.
- Production OIDC/MFA/FORTRESS integration.
- Real Hetzner or other provider adapter.
- Real server, volume, network, firewall or IP provisioning.
- Public authoritative DNS or registrar delegation.
- Public API deployment, DNS records or TLS endpoints.
- Production metering, invoicing, payment collection or customer billing.
- Production backup, restore, monitoring and incident operations.

## Activation dependencies

1. Provider integration must complete and be independently verified.
2. Existing account resources must be inventoried before any purchase.
3. Region, size, image and all recurring/one-off charges must be retrieved fresh.
4. A proposed topology and maximum monthly spend must be presented for explicit approval.
5. Real resources must be provisioned through approved idempotent workflows.
6. Host hardening, DNS, TLS, backups, restore, monitoring and FORTRESS acceptance must pass.
7. Customer-facing service status remains disabled until independent end-to-end checks pass.

## Status vocabulary

This branch is a source-code proposal. It is not a deployed or operational cloud service. The mock provider is test-only and cannot create billable infrastructure.
