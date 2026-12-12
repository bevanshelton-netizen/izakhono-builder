# I-BANK — Investor Infrastructure Demonstration Plan

## Investment thesis
IZAKHONO is building a controlled technology platform for a digital-first banking proposition. The objective is to own the product experience, application engines, orchestration, integration contracts, operational tooling and security architecture while using appropriately authorised institutions for regulated banking functions during the partner-led phase.

This is a build-and-prove programme, not a claim that I-BANK is already a licensed or operating bank.

## What IZAKHONO intends to own and demonstrate
- Independent I-BANK application engine and customer experience.
- Independent I-PAY payment and merchant-services engine, connected through a versioned server-to-server contract.
- FORTRESS risk/security integration boundary.
- Identity, access-control, consent, audit, observability and incident workflows.
- Deployment automation, environment separation, backups, recovery and release controls.
- Documented data ownership, portability and exit paths from infrastructure vendors.
- A repeatable Node software-runtime model. NODE01 is a logical software identity, not a physical server or machine.

## What remains with authorised institutions
Until the required regulatory permissions are obtained, a contracted authorised bank/provider must own and perform the regulated functions assigned to it, including account issuance, deposit custody, payment execution and settlement. I-BANK must not accept deposits or represent itself as a licensed bank.

## Investor proof matrix

| Proof item | Evidence required | Status at this milestone |
|---|---|---|
| Product ownership | Source repository, independent product boundaries, release history | Foundation prototype committed |
| I-BANK/I-PAY interoperability | Versioned API contract, schemas, contract tests | Draft contract and schema work in progress |
| Infrastructure control | Verified Node/runtime inventory, deployment logs, access policy | Must be evidenced from authorised Nodes |
| Resilience | Backup/restore drill, failover test, recovery time and recovery point | Not yet evidenced |
| Security | Threat model, dependency scan, access review, secrets handling, penetration test | Not yet evidenced |
| Operational maturity | Monitoring, alerting, incident runbooks, audit logs | Not yet evidenced |
| Banking readiness | Sponsor-bank agreement, legal perimeter, compliance and risk approvals | Not yet evidenced |
| Financial readiness | Costed build plan, vendor dependencies, unit economics | Model assumptions require validation |

## Demonstration sequence
1. Run the I-BANK prototype in a controlled non-production environment.
2. Demonstrate independent build and deployment of I-BANK without depending on I-PAY's runtime.
3. Demonstrate I-PAY contract tests using a mock provider; no real funds.
4. Demonstrate FORTRESS allow/deny/escalate test cases using synthetic data.
5. Demonstrate Node identity and runtime separation, including a controlled failover/recovery exercise.
6. Demonstrate access controls, audit trail, monitoring and incident response.
7. Present the sponsor-bank integration boundary and show which functions remain with the authorised partner.

## Investor evidence pack deliverables
- System context and deployment diagrams.
- Product ownership and dependency register.
- Node/runtime inventory with verified status and ownership.
- Build pipeline logs and reproducible release artefacts.
- API specifications and automated contract-test results.
- Backup/restore and failover evidence.
- Security assessment and remediation register.
- Sponsor-bank operating model and regulatory responsibility matrix.
- Transparent cost base, vendor concentration and exit strategy.

## Claims discipline
Do not describe a component as owned infrastructure merely because it is branded by IZAKHONO. Distinguish owned software, controlled configuration, leased compute, third-party managed services and regulated partner services. Do not call a prototype production-ready. Do not claim a Node, deployment, backup, recovery exercise, partner or certification is operational until independently evidenced.

## Investor-facing statement
"IZAKHONO is developing the technology foundation for I-BANK in-house, with independently deployable product engines and controlled integration boundaries. Our market-entry model uses authorised banking partners for regulated services while we build the capability, governance and evidence required for a future independent banking licence."
