# IZAKHONO FORTRESS — Recursive Onion-Cycle Operating Standard

**Status:** Governing engineering and operations standard  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Applies to:** FORTRESS, GUARDIAN, SENTINEL, NODE software identities, EDGE, HOST, FABRIC, PROVISIONER, DEPLOYER, data services and every connected IZAKHONO product.

## 1. Governing principle

FORTRESS operates like opening an onion: one security layer at a time, from the outermost exposure to the innermost governance and assurance layer. Each layer is discovered, inspected, tested, validated, hardened, retested, documented and verified before the cycle advances.

After the innermost layer passes verification, FORTRESS immediately begins a new cycle at the outermost layer. There is no permanent-completion state. A successful cycle is a dated evidence checkpoint, not a declaration that the system is secure forever.

A newly discovered issue may invalidate an earlier layer. FORTRESS must reopen that layer and repeat its assessment while retaining the earlier evidence.

## 2. The twelve layers

| Order | Layer | Assessment scope |
|---:|---|---|
| 1 | External exposure | Domains, DNS, EDGE, public endpoints, certificates and attack surface |
| 2 | Network protection | Segmentation, default-deny policy, ingress/egress, service-to-service paths |
| 3 | Infrastructure integrity | Software runtime identity, replaceable execution bindings, configuration, provisioning |
| 4 | Identity and access | Owner, workforce, customer and service identities; MFA; sessions; privilege boundaries |
| 5 | Application security | APIs, web routes, input handling, authorization, dependencies and tenant boundaries |
| 6 | Data protection | PostgreSQL, object storage, encryption, retention, isolation and data lifecycle |
| 7 | Secrets and cryptography | Key custody, certificates, signing, rotation, revocation and secret exposure |
| 8 | Software supply chain | Source provenance, dependencies, build integrity, artifacts and release authority |
| 9 | Monitoring and intelligence | GUARDIAN/SENTINEL telemetry, vulnerability intelligence, correlation and alert quality |
| 10 | Incident response | Triage, investigation, containment, approved remediation and recovery |
| 11 | Continuity and resilience | Backup integrity, restore drills, failover, recovery objectives and continuity |
| 12 | Governance and assurance | Audit evidence, risk acceptance, policies, compliance mapping and independent testing |

## 3. Mandatory phase sequence at every layer

1. **DISCOVER** — enumerate in-scope assets, interfaces, identities, dependencies and owners.
2. **INSPECT** — review current configuration, implementation, trust boundaries and prior evidence.
3. **TEST** — perform safe, authorized tests appropriate to the layer. No destructive test without a separately approved plan.
4. **VALIDATE** — confirm findings, reproduce safely, distinguish confirmed issues from signals, and verify dependencies.
5. **HARDEN** — propose and implement approved changes under change control. No silent privilege escalation or autonomous destructive remediation.
6. **RETEST** — repeat the original test and relevant regression tests; failures block progression.
7. **DOCUMENT** — preserve findings, change references, test outputs, timestamps, actors, residual risk and evidence digests.
8. **VERIFY** — an authorized verifier confirms the evidence is complete, the fix is effective and dependencies are verified.

A phase cannot be skipped. Failed TEST, RETEST, HARDEN or VERIFY attempts are written to the evidence journal and leave the cycle BLOCKED at that phase; a later passing retry is required to advance. HARDEN also requires a separate approval reference. Final VERIFY requires dependency verification.

## 4. Reopening and cross-layer effects

A finding in one layer can affect several layers. For example, a data-store weakness may require reopening application authorization, identity, network segmentation and external exposure. The cycle controller must support reopening any layer by its stable identifier, restart that layer at DISCOVER, retain all prior evidence, and record the reason and triggering finding.

GUARDIAN continuously watches operational signals between full FORTRESS cycles. A high-confidence event can trigger a scoped reassessment immediately; it must not wait for the next scheduled cycle.

## 5. Evidence and assurance requirements

Each phase record must bind at least: cycle number, layer identifier, phase, asset/scope identifier, evidence reference and digest, accountable actor/service identity, timestamp, result, tool/version, relevant dependency state and any approval/change reference. Evidence must be tenant-scoped, tamper-evident and append-only in the production audit store. Secrets and raw credentials must never be copied into evidence.

A dashboard may show a layer as verified only against fresh, complete evidence for the current cycle and current asset/configuration revision. A stale result is **STALE**, missing evidence is **UNKNOWN**, a failed check is **FAILED**, and a verified result is **VERIFIED**. No permanent green status.

## 6. Safe operational boundaries

- Default deny for inbound and outbound network paths unless explicitly allowed.
- All discovery and testing must remain within a verified, authorized scope.
- No credential guessing, exploit execution, persistence, malware, destructive testing or unauthorized scanning.
- Remediation that changes production access, routing, identity, data or availability requires the applicable owner approval and rollback plan.
- A failed verifier, missing evidence store, unavailable identity provider or unknown dependency fails closed for promotion.
- The system must never confuse source/CI success with production deployment, live monitoring, certification or customer acceptance.
- NODE01 remains a logical software identity; any execution environment is separate and replaceable.

## 7. Release and institutional reporting

FORTRESS reports cycle-by-cycle evidence: scope, coverage, findings, severity, remediation status, regression status, exceptions, evidence freshness and independent review. It must not issue an unqualified claim that a customer is "secure" or "certified." Bank and government assurance packs must distinguish internal control evidence from independent assessment and formal certification.

## 8. Implementation contract

The deterministic state machine is implemented in `src/onion-cycle.ts` with tests in `src/onion-cycle.test.ts`. It enforces the ordered twelve-layer / eight-phase progression, evidence references, hardening approval, passing retest/verification, dependency verification, automatic cycle restart and layer reopening. The append-only journal records the accountable actor on every event; canonical hash verification, PostgreSQL transaction adapter and orchestration service are implemented in `src/cycle-journal.ts` and `src/cycle-service.ts`. The authenticated application boundary in `src/cycle-access-service.ts` enforces OWNER/SECURITY_ADMIN write permissions and tenant-scoped read access. `src/cycle-api.ts` exposes a framework-neutral HTTP handler with session resolution, request-size limits, strict payload validation and no-store responses. `src/guardian-cycle-bridge.ts` accepts only signature-verified CRITICAL/HIGH events at or above the configured confidence threshold and reopens the mapped layer; it does not perform remediation.

The state machine is not itself a production scheduler, scanner, durable evidence store, identity provider or signing service. Those capabilities must be connected through authenticated IZAKHONO-owned runtime adapters and verified before production deployment. It deliberately performs no network scan and no infrastructure mutation.

## 9. Acceptance criteria

- All twelve layers and eight phases exist as stable enumerations.
- The state machine refuses skipped phases and failed TEST/RETEST/VERIFY results.
- HARDEN cannot advance without approval evidence.
- The innermost verified layer automatically starts the next cycle at layer one.
- Reopening any layer returns to DISCOVER and preserves previous evidence.
- Automated tests cover normal progression, rejection paths, restart and reopening.
- Production adapters persist signed, tenant-scoped evidence and expose freshness/coverage.
- GUARDIAN can trigger a scoped reopen from signature-verified, high-confidence events through an authenticated production event-verifier adapter.
- PostgreSQL runtime access is tenant-scoped, append/read-only and protected by RLS; the runtime role cannot bypass RLS.
- Concurrent journal writers are serialized per tenant and stale writers fail closed.
- The live operational cycle is independently observable and continuously repeatable.
- The HTTP handler is mounted behind the existing IZAKHONO authentication/session resolver and is covered by request/authorization tests.
