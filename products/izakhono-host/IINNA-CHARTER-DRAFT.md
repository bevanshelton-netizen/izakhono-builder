# IINNA — IZAKHONO Internet Naming & Numbers Authority

**Document status:** Proposed governance charter and operating policy.  
**Namespace status:** `.iz` is an IZAKHONO private/alternative namespace in this project; it is not represented as a globally delegated public top-level domain.  
**Legal status:** This document does not establish a separate legal person, regulator, public authority, accredited registrar, or ICANN-recognised registry.

## 1. Purpose

IINNA is the proposed independent governance function for the IZAKHONO-controlled `.iz` namespace. Its purpose is to administer a stable, secure, transparent and accountable naming system for participating organisations, services, devices and people within the IZAKHONO digital ecosystem.

IINNA governance and IZAKHONO Internet OS implementation are separate responsibilities:
- **IINNA:** namespace policy, registry rules, registrar requirements, reserved names, dispute process, security and public accountability.
- **IZAKHONO Internet OS:** registry software, DNS control plane, resolver services, identity, certificates, hosting integrations, monitoring and client configuration.

## 2. Scope and boundary

IINNA may govern names and identifiers within the private `.iz` environment and any networks that explicitly trust its root and resolvers. It must not misrepresent this namespace as globally delegated or universally resolvable through the public DNS root.

Public Internet names continue to use the existing global DNS hierarchy. The IZAKHONO resolver must forward public DNS queries through a secure, policy-controlled route and must not silently substitute answers for unrelated public names.

## 3. Registry principles

1. One authoritative registry record per registered name.
2. Registrant identity and authority must be recorded and verified proportionately.
3. Domain control must be proven before a name becomes active.
4. Registration, renewal, suspension, expiry and transfer events must be auditable.
5. Reserved and protected names must be published with reasons and an appeal path.
6. Registrants must receive notice and an opportunity to respond before non-emergency adverse action.
7. Emergency suspension is limited to credible security, abuse, legal or safety risks and must be reviewed promptly.
8. Registry operators and registrars must not access registrant content merely because they administer a name.
9. Registration does not confer ownership of a trademark or other intellectual property.
10. No domain is described as active until its state and resolver publication are independently verified.

## 4. Registration lifecycle

The software lifecycle is:
- `pending_verification`
- `active`
- `suspended`
- `expired`
- `transferred`

A pending registration receives a unique DNS TXT challenge. Activation requires matching evidence with a trustworthy observation timestamp. A registry status change alone does not prove that DNS has been published or that a client can resolve the name.

## 5. Registrar framework

A future registrar programme may support direct IZAKHONO registration and accredited third-party registrars. Before accreditation, publish:
- eligibility and identity requirements;
- technical and security controls;
- service-level and continuity requirements;
- data protection and breach notification rules;
- fee disclosure and refund policy;
- transfer, renewal and redemption rules;
- audit, suspension and appeal procedures.

No external registrar is accredited by this draft.

## 6. Root governance and key custody

The private root zone, trust anchors and signing keys are critical infrastructure. Root-key operations must use separation of duties, multi-person approval, hardware-backed protection where available, documented ceremonies, offline recovery copies, rotation procedures and independent audit. No root key or signing secret may be committed to source control.

## 7. Disputes and appeals

A published dispute policy must cover name conflicts, impersonation, fraud, trademark claims, abuse, transfers and suspension. Decisions must record evidence, reasons, decision-maker, notice, response and appeal outcome. Emergency actions must be narrowly scoped and time-limited where possible.

## 8. Privacy and data protection

Collect only the registrant data required to operate the registry, prevent abuse and meet applicable law. Restrict access by role, log privileged access, define retention periods, protect backups and provide a correction process. Public directory data must be minimised by default.

## 9. Security and resilience

The operating design must provide:
- authoritative DNS separated from recursive resolution;
- encrypted administrative access and authenticated zone transfers;
- DNSSEC for the private root and zones where supported by the chosen resolver model;
- at least two independently operated authoritative instances before any availability claim;
- geographically and network-diverse backups and recovery;
- rate limits, abuse handling, monitoring and incident response;
- documented root-key compromise and namespace recovery procedures.

## 10. Public Internet compatibility

The `.iz` resolver must be opt-in and clearly identified. Devices and applications must be configured to use it; ordinary public resolvers will not automatically know the private namespace. The gateway must preserve public DNS resolution and prevent namespace leakage or collisions. Any future application for public delegation is a separate legal, policy, technical and financial project requiring explicit owner approval.

## 11. Independence and accountability

The authority function should publish policy versions, reserved-name lists, aggregate registration statistics, material security notices, dispute outcomes in privacy-safe form, and annual operational reports. Governance should progressively include independent technical, legal, security and registrant representation.

## 12. Adoption

This charter is a draft operating baseline for engineering and internal review. It becomes binding only after the owner formally adopts it, establishes the appropriate legal and governance structure, appoints accountable operators, and publishes final policies.
