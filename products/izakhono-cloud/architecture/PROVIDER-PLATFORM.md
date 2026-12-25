# IZAKHONO CLOUD — Provider Platform Architecture

## Purpose

Build an IZAKHONO-owned cloud provider: the customer control plane and service platform are IZAKHONO products, and the long-term compute, network and storage capacity is owned or directly controlled by IZAKHONO. The platform must not become permanently dependent on a single external cloud supplier.

## Ownership boundaries

| Layer | IZAKHONO responsibility | External dependency policy |
|---|---|---|
| Customer/control plane | Own APIs, tenant state, resource IDs, policy, audit, jobs and console | No external provider is source of truth |
| Compute | Own resource catalog, scheduler, lifecycle and provider contracts | Proxmox adapter first; replaceable substrate |
| Network | Own IPAM, network intent, firewall policy and routing orchestration | Approved carriers/transit/registrars may supply connectivity |
| Storage | Own volume/object/backup contracts and recovery policy | Storage hardware/software can be replaced |
| Identity/security | Own tenant isolation, RBAC, approvals, secrets and audit | FORTRESS policy is mandatory |
| Metering/commerce | Own usage ledger, price book, invoices and reconciliation | Payment gateway is an execution adapter, not the billing ledger |
| Customer experience | Own console, API, docs, support and status | No third-party hosting console dependency |

## Control-plane resource contract

Every resource has:
- IZAKHONO-generated immutable resource ID;
- tenant and project scope;
- resource type and API version;
- desired specification and lifecycle state;
- region and availability-zone intent;
- logical software identity where relevant;
- separate execution-host/provider binding fields;
- owner approval and audit history for privileged actions;
- provider resource ID stored only as a replaceable locator;
- idempotency key and operation/job record;
- acceptance evidence before public-live status.

The control plane must never use NODE01 as a provider node, hostname, VM ID, server, machine or hardware identifier. NODE01 is the stable software identity. Compute instances and provider resources are separate records.

## Initial compute adapter: Proxmox VE

Proxmox VE is the first hypervisor API target because the original IZAKHONO CLOUD foundation selected it as the initial virtualisation layer. The adapter supports inventory reads and a guarded VM lifecycle surface. It does not assume a Proxmox cluster exists.

The provider adapter is isolated under `providers/`. Provider-specific IDs, node names, API paths and authentication stay inside that adapter. The domain model never exposes Proxmox-specific identifiers as IZAKHONO resource IDs.

## Scheduler and capacity

No capacity is schedulable unless a signed/verified inventory record includes:
- resource owner and administrative authority;
- region, zone and failure domain;
- compute, memory and storage capacity;
- network reachability and address capacity;
- health/maintenance state;
- backup/restore class;
- FORTRESS posture and inspection timestamp.

Unknown or stale inventory returns `capacity_unverified`; it never silently schedules to a guessed provider. Initial capacity inventory is deliberately empty until actual infrastructure is verified.

## Network and storage contracts

The next implementation layer must define independent provider-neutral resource contracts:
- private networks, VLAN/VXLAN/SDN segments and route tables;
- IPv4/IPv6 address pools, public IPs, DNS bindings and security groups;
- block volumes, attachment state, snapshots and restore points;
- object buckets, versioning, retention and lifecycle;
- tenant-level quotas and isolation boundaries.

No public route, firewall, DNS, volume or storage resource is mutated by this foundation.

## Security and approvals

- Provider credentials are server-side secrets and never enter source, browser code, logs or customer-visible output.
- TLS certificate verification is mandatory.
- Mutation is disabled by default.
- Every mutation requires an explicit owner approval token, idempotency key and allowlisted provider target.
- API callers must be authenticated and tenant-authorized by the future control-plane gateway.
- High-risk actions require FORTRESS policy evaluation, audit, rollback/recovery plan and approval evidence.
- The adapter is not a substitute for the control-plane authorization gateway.

## Metering and payments

Metering records actual resource usage as immutable events. Billing derives invoice lines from those events and a versioned price book. Payment providers only execute collections/refunds after invoice authorization and reconciliation. This foundation does not create live charges, activate iKhokha or enable payouts.

## Deployment stages

1. Software contract and deterministic tests.
2. Isolated provider integration tests against a disposable lab.
3. Verified private capacity inventory and FORTRESS review.
4. Owner-approved private pilot with no public customer commitments.
5. Backup/restore, network isolation, failure recovery and cost acceptance.
6. Controlled customer beta and independently verified production service.

## Non-goals for this foundation

This is not a claim that IZAKHONO currently owns a data centre, has a Proxmox cluster, has public IP space, has carrier/transit agreements, or has live compute capacity. Hardware purchases, colocation, contracts, provider credentials and production activation require separate explicit approval.
