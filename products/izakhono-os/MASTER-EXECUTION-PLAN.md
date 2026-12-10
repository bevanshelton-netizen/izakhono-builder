# IZAKHONO ONE — Master Company Execution Plan

Status: strategic operating plan. This document authorizes planning and engineering within existing approved access; it does not authorize spending, contracts, public launches, DNS changes, production migrations, device flashing or external outreach.

## 1. Mission

Build an independent, privacy-first computing company that delivers a trusted operating system, secure internet universe, business services and eventually branded computers through qualified manufacturing partners.

## 2. Strategic rules

- IZAKHONO-owned infrastructure first; external providers are adapters or temporary fallbacks where necessary.
- Logical software nodes are not physical machines. NODE01 is a software control-plane component; execution hosts are separately identified.
- Each product has an independently deployable engine. Shared platform services are permitted; one product must not be required to run another product.
- No advertising IDs, behavioural profiling, sale of personal data or covert telemetry.
- Core local computer functions must not require a cloud account.
- Interoperate with the open internet and open file formats.
- Do not claim live, secure, certified, supported or production-ready without evidence.
- No spend, external contract, production DNS change, customer-data migration, firmware flash or customer traffic move without explicit approval.

## 3. Portfolio

1. CORE OS Desktop — first engineering product.
2. Secure Internet Universe — browser, secure connect, identity, communications, workspace, search and app catalogue.
3. CORE OS Server — follow-on deployment target.
4. FORTRESS — optional trust/security services and integrations.
5. IZAKHONO Cloud & Edge — owned control plane, hosting and device/service management.
6. CORE OS Mobile — separate qualification programme after desktop foundation.
7. IZAKHONO ONE hardware — OEM/ODM-preloaded computers after qualification.

## 4. Customer segments and first use cases

### First beachhead
Small and medium businesses, professional users, education providers and institutions needing manageable computers, privacy controls, reliable support and predictable costs.

### Initial use cases
- A secure everyday business laptop.
- A managed computer fleet for a small organisation.
- A private local-first workstation for professionals.
- A small on-premises server/edge appliance for selected business workloads.

Do not pursue every segment simultaneously. Start with one customer segment and validate its needs through interviews and pilot commitments.

## 5. Revenue model

Potential revenue streams:
- Hardware sales and deployment services.
- Business fleet setup, management and support.
- Optional hosted email, workspace, cloud backup and collaboration.
- Enterprise security and FORTRESS services.
- Server/edge deployments and managed maintenance.
- Paid migration, training and professional services.

Basic privacy and local security must not be paywalled. Do not assume recurring revenue until willingness to pay and service costs are validated.

## 6. Operating workstreams

### A. Product and engineering
Own architecture, backlog, user experience, build pipelines, release criteria and product quality.

### B. Security and privacy
Own threat model, secure development, SBOM, signing, vulnerability response, privacy inventory, independent assessments and incident readiness.

### C. Infrastructure and operations
Own build/release infrastructure, registries, DNS, identity, monitoring, backup, recovery, deployment automation and cost controls. Reuse existing IZAKHONO infrastructure work; do not create duplicate control planes.

### D. Hardware and supply chain
Own OEM qualification, sample testing, BOM control, factory image process, warranty and RMA model.

### E. Commercial and customer success
Own customer research, pricing, sales pipeline, support, onboarding, training, documentation and retention.

### F. Legal, finance and governance
Own IP/licensing review, privacy terms, contracts, tax/VAT, consumer obligations, product liability, insurance, accounting, cash forecasts and board-level approvals.

## 7. Minimum team capabilities

The programme requires accountable coverage for:
- Product leadership and delivery.
- Linux/kernel/desktop engineering.
- Browser and application integration.
- Cloud/platform and release engineering.
- Security engineering and independent assessment.
- UX, accessibility and technical writing.
- Hardware qualification and OEM relationship.
- Sales, support and customer success.
- Finance, legal and compliance.

One person may cover multiple roles initially, but no critical responsibility may be ownerless. Use contractors or specialist partners only with defined deliverables, access controls and IP/confidentiality terms.

## 8. Phased roadmap and gates

### Phase 0 — Baseline and governance
- Reconcile current mainline OS branch and old alpha work.
- Inventory existing infrastructure components and dependencies.
- Confirm target customer, first supported hardware class and release scope.
- Approve threat model, privacy invariants, licensing policy and product naming.
- Establish budget ceiling and decision rights.

Exit gate: architecture and first-release scope approved; no duplicate infrastructure work.

### Phase 1 — Engineering desktop alpha
- Produce a repeatable Debian-based live image.
- Pass automated source and package checks.
- Build ISO and verify hash/signature workflow.
- Boot and test in a virtual machine.
- Test offline basics, install path, recovery and update behavior.
- Document limitations and supported VM configuration.

Exit gate: build reproducible enough to repeat; VM evidence and logs retained. This is not yet hardware certification.

### Phase 2 — Hardware alpha and secure internet foundation
- Select candidate laptop samples only after supplier research.
- Test drivers, suspend/resume, Wi-Fi, Bluetooth, audio, camera, battery and peripherals.
- Integrate maintained browser engine with privacy and isolation policy.
- Implement visible encrypted-DNS configuration and threat-blocking controls.
- Prototype identity/passkey integration and signed app catalogue.
- Complete security review and accessibility checks.

Exit gate: exact hardware configuration tested; security and privacy assertions have evidence.

### Phase 3 — Private business pilot
- Add managed deployment, recovery, backup and support workflows.
- Run a small opt-in pilot with written terms and support boundaries.
- Measure reliability, support load, performance, customer satisfaction and cost per device.
- Fix defects before public scale.

Exit gate: pilot acceptance criteria and unit economics met.

### Phase 4 — OEM-preloaded commercial launch
- Sign OEM/ODM and distribution agreements.
- Finalize BOM, factory image process, warranty/RMA and service responsibilities.
- Complete regulatory and security documentation.
- Launch one qualified laptop configuration first.
- Expand only after returns, supply, support and margins are stable.

### Phase 5 — Expansion
- Server and Edge editions.
- Broader app and workspace services.
- Additional hardware models.
- Mobile platform qualification.
- Distributed Fabric only where customer consent, security and economics justify it.

## 9. Key performance indicators

### Product quality
- Successful build rate and reproducibility.
- Install and boot success rate.
- Critical defect count and time to resolution.
- Update success, rollback and recovery success.
- Hardware compatibility pass rate.
- Battery, performance and accessibility measurements.

### Security and privacy
- Critical vulnerability remediation time.
- Percentage of releases with SBOM and signed provenance.
- Percentage of supported configurations with verified updates.
- Privacy tests passed; unauthorized outbound data flows detected.
- Independent assessment findings closed.

### Commercial
- Qualified customer interviews and pilot commitments.
- Customer acquisition cost and sales conversion.
- Gross margin after freight, tax, payment, support, warranty and returns.
- Return/defect rate and support hours per device.
- Recurring service attach rate and churn, where applicable.
- Cash runway and committed liabilities.

Targets must be set after baseline measurement; do not invent success numbers.

## 10. Financial discipline

- Build a 12-month cash forecast before hardware commitments.
- Separate engineering costs, operating costs, legal/compliance costs and inventory exposure.
- No large inventory purchase before pilot evidence or firm customer commitments.
- Model low/base/high cases for unit volume, margin, returns, foreign exchange and warranty.
- Preserve a contingency reserve.
- Do not finance hardware through customer deposits unless refund, delivery and consumer-law obligations are clear.
- Review every recurring external service and move to owned infrastructure only when total cost, reliability and operational capability justify it.

## 11. Go-to-market

1. Demonstrate a working engineering image honestly.
2. Publish product principles, supported hardware and release status.
3. Recruit design partners for a controlled pilot.
4. Produce an OEM qualification pack and test evidence.
5. Build a direct business-sales pipeline.
6. Launch through business customers and selected distribution partners.
7. Expand consumer retail only after support and fulfilment are dependable.

Marketing must distinguish prototype, alpha, beta, certified and released products.

## 12. Risk register

- **Scope explosion:** control through one first customer segment and one desktop configuration.
- **Security reputation damage:** independent assessment, transparent disclosure and no exaggerated claims.
- **Hardware incompatibility:** exact BOM qualification and sample testing.
- **Cash-flow strain:** no speculative inventory; staged commitments.
- **Upstream dependency risk:** track support windows, maintain forks only when justified, and plan migrations.
- **OEM dependency:** non-exclusive agreements and alternative qualified suppliers.
- **Cloud lock-in:** exportability, open protocols and infrastructure portability.
- **Support overload:** limit supported configurations and publish support boundaries.
- **Licensing/IP disputes:** maintain SBOM, notices, trademark clearance and contributor agreements.
- **Founder bottleneck:** documented decision rights, delegated owners and operating cadence.

## 13. Management cadence

- Weekly engineering review: blockers, build status, defects and release evidence.
- Weekly commercial review: leads, customer feedback, OEM pipeline and cash exposure.
- Monthly security review: vulnerabilities, dependency status, privacy tests and incidents.
- Monthly finance review: cash, forecast, commitments and unit economics.
- Quarterly strategy review: priorities, product-market evidence and whether to scale, pause or stop.

## 14. Immediate priorities

1. Verify the current OS CI run and correct failures.
2. Review the mainline branch and old alpha for safe, valuable code to port.
3. Complete the threat model and security acceptance gates.
4. Build and boot the first ISO in a VM.
5. Create the OEM partner brief and hardware qualification checklist.
6. Validate the first customer segment and service willingness to pay.
7. Produce a costed pilot plan before any purchase or public launch.

## 15. Definition of success

IZAKHONO ONE succeeds when customers can buy a supported computer, use it securely and privately, obtain reliable updates and human support, run the applications they need, move their data freely, and trust that the company will still support the product.

The objective is not to own every layer on day one. It is to own the customer experience and progressively earn control of the critical technology layers through evidence, capability and disciplined execution.
