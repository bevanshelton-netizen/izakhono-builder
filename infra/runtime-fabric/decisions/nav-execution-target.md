# IZAKHONO NAV — Execution Target Decision Record

**Decision:** OPEN — no execution target approved  
**Product:** IZAKHONO NAV v1.0  
**Logical control-plane identity:** NODE01 (software)  
**Production status:** BLOCKED — no target binding or live-runtime evidence  
**Last reviewed:** 2026-11-28

## Purpose

Record the explicit selection and authorization of the execution capacity on which the NAV release will run. This record prevents a repository manifest, CI runner, provider account, or logical NODE identity from being mistaken for an approved production host.

## Non-negotiable architecture boundaries

- NODE01 is IZAKHONO software, not a physical server, workstation, VM, or mandatory GitHub runner.
- NODE01–NODE04 are software node identities. Their execution hosts are separate infrastructure.
- GitHub Actions is CI/evidence infrastructure, not the production runtime.
- IZAKHONO-controlled Runtime Fabric is the canonical production path.
- External hosting is optional resilience only and requires separate explicit approval.
- The Contabo VPS manifest is currently `external-resilience`, `PROVISIONABLE`, `publicTraffic: false`; it is not an approved primary target or evidence of provisioning.
- No infrastructure may be created, resized, purchased, exposed publicly, or charged until the owner explicitly approves the exact target and cost.

## Candidate target decision

**Selected target:** NOT SELECTED  
**Target class:** NOT SELECTED  
**Provider / ownership:** NOT VERIFIED  
**Region / data residency:** NOT SELECTED  
**Execution host identifier:** NOT ASSIGNED  
**Runtime software identity:** NAV-OWNED-01 (proposed runtime ID only; not a provisioned node)  
**Operator / accountable owner:** NOT ASSIGNED  
**Capacity:** NOT MEASURED  
**Network boundary / ingress:** NOT DESIGNED  
**Persistent storage / backup:** NOT DESIGNED  
**Secrets delivery:** NOT DESIGNED  
**Monitoring / alerting:** NOT CONFIGURED  
**Rollback owner and procedure:** NOT APPROVED

No candidate is considered selected until all required fields are completed from verified evidence and the owner approves the record.

## Required evidence before target approval

1. Confirm that the infrastructure is controlled by IZAKHONO or explicitly classify it as external resilience.
2. Identify the actual provider/account and target resource without exposing credentials.
3. Record region, data-residency implications, host/resource identifier and responsible operator.
4. Measure available CPU, RAM, disk, I/O and network capacity against the NAV owned-stack preflight; include headroom for South Africa routing, search and tile imports.
5. Confirm private management access, inbound/outbound network policy, firewall rules and public ingress design.
6. Define persistent volumes, backup destination, restore test and data-source-of-truth boundaries.
7. Define secret injection, patching, monitoring, incident response and rollback.
8. Record one-time and recurring costs, including compute, storage, bandwidth, backups, IPs, taxes and support.
9. Obtain explicit owner approval of the exact target, configuration and maximum cost before provisioning or activation.

## Deployment gates after approval

- Bind the approved target through a concrete Runtime Fabric deployment adapter.
- Build or retrieve the immutable NAV release artifact and verify its checksum.
- Run the owned-stack preflight on the selected target.
- Activate routing, search and South Africa map-tile services; verify their actual data and health.
- Run the NAV production verifier and real API checks for health, runtime identity, search, route and tiles.
- Complete Android/web device acceptance, including GPS, voice, signal-loss and offline behavior.
- Complete backup and isolated restore verification.
- Keep public ingress disabled until the owner separately approves DNS/public-edge cutover.
- Record timestamps, release hashes, runtime identity and raw verification evidence.

## Approval record

The owner must explicitly approve:

- [ ] The exact execution target and its ownership classification.
- [ ] The region and data-residency arrangement.
- [ ] The measured capacity and deployment configuration.
- [ ] The one-time and recurring cost ceiling.
- [ ] The private deployment and operational access model.
- [ ] The rollback and backup/restore plan.

**Owner approval:** PENDING  
**Approval date:** PENDING  
**Approved target ID:** PENDING  
**Maximum approved spend:** PENDING

Until approval is recorded, status remains **BLOCKED — NO TARGET SELECTED**. No deployment, provisioning, DNS change, public exposure, or expenditure is authorized by this document.
