# IZAKHONO HOST — Logical Node Roles and Execution Fabric

**Architecture boundary:** NODE01/NODE02/NODE03 and workload roles are software/orchestration identities. They are not physical machines, laptops, virtual machines or cloud instances.

## Roles

| Logical role | Primary responsibility |
|---|---|
| CONTROL | Provisioner, customer state, jobs, audit and operator control |
| EDGE | Public HTTP/HTTPS ingress and tenant routing |
| DNS | Authoritative and secondary DNS |
| RUNTIME | Customer site execution and static assets |
| DATA | PostgreSQL, MinIO and Valkey |
| MAIL | Owned mail services and acceptance |
| BACKUP | Independent encrypted backup and restore |
| FORTRESS | Secrets, identity, access policy and security telemetry |

A logical node identity may be assigned one or more workload roles. Roles are software scheduling and orchestration units. The provider adapter maps them to replaceable execution resources without changing the logical identity.

## Logical node baseline

The following is a logical role-placement proposal, not a list of provisioned resources:

- NODE01: CONTROL + EDGE + RUNTIME
- NODE02: EDGE + RUNTIME + DNS secondary
- NODE03: EDGE + RUNTIME + DNS secondary + BACKUP
- Dedicated DATA, MAIL and FORTRESS logical roles can be added without changing the customer provisioning contract.

No physical or virtual resource is implied by a logical node name. Provider resource IDs, supplier accounts, regions, capacity and failure domains are stored in separate runtime-binding records.

## Traffic

Internet → IZAKHONO DNS → healthy approved provider execution resource carrying the EDGE workload → native IZAKHONO HOST runtime → customer site.

Control-plane traffic remains private. Data services are never exposed directly to the public Internet.

## Non-negotiable rules

1. IZAKHONO owns the logical platform, software, customer state and service contracts.
2. No Vercel, Netlify or other hosted application platform is required for production runtime.
3. External providers may be bounded, reversible execution-resource suppliers, registrars or integrations.
4. Customer state must survive loss or replacement of an execution resource.
5. Site content must be independently recoverable.
6. DNS must have independent secondary capacity.
7. PostgreSQL, object storage and cache services require health and recovery evidence.
8. Backups must be restorable onto another approved execution resource.
9. Secrets must never be committed to Git or browser code.
10. The provisioning engine must never declare LIVE without acceptance evidence.

## Runtime binding

A provider binding is distinct from the logical node identity and must identify:
- immutable provider resource ID and stable provider locator;
- provider and account reference (never secret credentials);
- region and failure domain;
- OS/image, CPU, RAM, storage and network capacity;
- private/public network and firewall observations;
- FORTRESS authorization and service identity;
- intended environment and workload roles;
- backup, monitoring, recovery and decommission plan;
- owner approval and verification evidence timestamps.

A management/monitoring agent ID is only a reference to an enrolled execution resource. It does not define NODE01 and does not create compute.

## Production authority

Repository code defines IZAKHONO-owned software. Approved providers supply replaceable execution capacity. NODE01 governs logical orchestration and workload state. Production activation requires an approved provider binding, automated preflight, staging validation and production acceptance. The owner's laptop is not a production host or an infrastructure prerequisite.
