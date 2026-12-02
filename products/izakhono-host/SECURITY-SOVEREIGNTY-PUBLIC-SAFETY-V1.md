# IZAKHONO Sovereignty, Security & Public Safety Directive v1

**Status:** Engineering directive and target architecture only. Not a certification, deployment record, or guarantee of immunity.

## 1. Mission

IZAKHONO will own or control the greatest practical amount of its software, platform intellectual property, infrastructure, data governance, security policy, keys, operational capability and recovery processes.

The system must resist unauthorised access, sabotage, espionage, fraud, coercion, service disruption, data theft, manipulation and attempts to endanger users or the public.

Public safety, privacy, human rights, service continuity and lawful accountability are first-class requirements. Security must not become a tool for arbitrary surveillance, retaliation, discrimination, censorship or unreviewable control.

No system can promise zero intrusions. The objective is to reduce attack surface, prevent and contain compromise, detect it early, preserve evidence, recover safely and learn from incidents.

## 2. Ownership and dependency boundaries

Own or control where feasible:
- source code, build pipelines, deployment definitions and software supply-chain policy;
- the private .iz registry, DNS zone data, resolver policy and trust anchors;
- identity and access policy, customer data governance, encryption policy and audit records;
- security operations, incident procedures, backups, recovery plans and telemetry;
- infrastructure configuration, orchestration, keys and administrative control planes;
- product designs, documentation, APIs and customer-facing platform experiences.

Maintain an asset and dependency register recording owner, operator, jurisdiction, location, access path, renewal terms, exit route and recovery dependency for every material service.

Do not claim ownership of the public Internet root, global routing, public certificate trust stores, telecom networks, electricity grids, customer endpoints or third-party hardware. Use these through documented, replaceable interfaces. Preserve portability, independent backups, data export, exit rights and tested fallbacks.

Never expose secrets, signing keys, recovery credentials or customer data in source control, logs, support tickets or public interfaces.

## 3. Zero-trust access

Apply zero-trust principles to every person, device, service, workload and administrator:
- no implicit trust based on office network, VPN, IP address, device ownership or job title;
- authenticate identity and device before access; continuously evaluate risk and session context;
- enforce least privilege, short-lived credentials, scoped tokens and just-in-time elevation;
- require phishing-resistant MFA for privileged access where supported;
- separate ordinary accounts from privileged administration;
- require multi-person approval for root, DNS trust-anchor, identity-provider, backup destruction and critical production-policy changes;
- isolate tenants, workloads, management planes, backups and production environments;
- deny by default and explicitly allow only necessary communication;
- provide tightly controlled, alerted, time-limited emergency access with post-event review.

No single person, service account, vendor, AI agent or administrator may silently gain unrestricted access to every environment and all customer data.

## 4. Defensive layers

### Network and infrastructure
Segment public edge, application, data, management, identity, backup and security-monitoring networks. Use hardened firewalls, ingress and egress policy, rate limits, DDoS mitigation and safe traffic filtering. Close unused ports and services; prohibit exposed administrative interfaces. Harden operating systems and containers, patch critical vulnerabilities by risk, remove unsupported components and separate critical DNS and backups across independent failure domains.

Protect against DNS abuse, cache poisoning, unauthorised zone transfers, resolver abuse and namespace collisions.

### Application and data
Use secure development lifecycle controls, peer review, dependency pinning, secret scanning, static and dynamic security testing, and software composition analysis. Validate inputs, encode outputs, protect sessions, apply CSRF protections where relevant and rate-limit sensitive actions. Encrypt data in transit and at rest, minimise collection and retention, separate tenant data and encryption contexts, control bulk exports, keep tamper-evident audit trails and immutable recovery copies. Test restores, not just backup creation.

### Identity and privileged control
Use strong MFA, secure recovery, role- and attribute-based authorization, separation of duties and periodic access reviews. Support immediate credential revocation and device quarantine. Protect signing keys with documented custody, rotation and recovery ceremonies. Require dual control for destructive, high-impact and public-safety-sensitive actions.

### Supply chain
Inventory software, libraries, firmware, hardware, vendors and operators. Verify provenance, signatures, checksums and build artifacts. Use reproducible or attestable builds where feasible. Maintain a software bill of materials for releases. Review dependencies, monitor vulnerabilities and end-of-life notices, and maintain tested vendor exit plans.

## 5. FORTRESS security operations

FORTRESS is the proposed central security and resilience capability. Integrate it with HOST, .iz registry and DNS, identity, hosting, storage, communications and business platforms through least-privilege interfaces.

Required capabilities:
- continuous asset and exposure inventory;
- central security event collection with protected time sources and tamper-evident retention;
- detection of anomalous logins, privilege escalation, token misuse, malware, suspicious DNS changes, data exfiltration, lateral movement and destructive actions;
- vulnerability management and prioritised remediation;
- endpoint and workload security monitoring;
- threat intelligence with source quality and confidence labels;
- incident case management, evidence preservation and chain of custody;
- automated containment only for pre-approved, reversible actions with bounded blast radius;
- human approval for destructive, externally consequential or public-safety-sensitive actions;
- independent security review, penetration testing and disaster exercises.

Do not use offensive retaliation, hack-back, malware, unauthorised surveillance or disruption against suspected attackers. Defend, isolate, preserve evidence, notify appropriate parties and use lawful response channels.

## 6. Public safety by design

Public safety is a core service requirement, not merely a cybersecurity subcategory.

Protect users against impersonation, account takeover, scams, coercion, stalking, doxxing, harassment, malicious content and fraudulent transactions. Provide accessible reporting and appeal channels, timely escalation, proportionate warnings and friction for high-risk actions. Minimise personal information exposure and prevent unauthorised bulk harvesting. Apply age-appropriate safeguards and enhanced protections for children and vulnerable users where relevant.

Consequential safety decisions require human review and a correction or appeal route. Do not use private messages or sensitive data for unrelated purposes.

For critical and safety-relevant services:
- define service criticality and recovery objectives for identity, DNS, communications, payments, education and other essential services;
- maintain emergency contact and escalation procedures appropriate to each service and jurisdiction;
- preserve reliable access to legitimate emergency information and public-service communications;
- prevent automated controls from indiscriminately blocking emergency communications or essential services;
- provide continuity and degraded-mode operation where safe and feasible;
- coordinate with competent emergency, law-enforcement, regulator and incident-response authorities when legally required or necessary to protect life, with privacy and due-process safeguards.

Appoint accountable security and public-safety owners. Maintain a risk register, public safety policy, incident reporting channels and response expectations. Perform privacy and human-rights impact assessments for high-risk features. Review false positives, wrongful suspensions and service-denial incidents. Require independent review for systemic safety failures.

## 7. Incident response and recovery

Maintain rehearsed playbooks for compromised administrators or signing keys, ransomware, data exfiltration, DNS/root/resolver compromise, identity-provider compromise, payment fraud, DDoS, provider failure, credible threats to life, supply-chain compromise and insider misuse.

Define severity, incident commander, containment authority, evidence handling, communications, legal and privacy escalation, recovery approval and post-incident review.

Recover using known-good builds, clean credentials, validated backups and independent verification. Do not reconnect compromised components merely to restore availability quickly.

## 8. Resilience and continuity

Maintain encrypted, offline or immutable backups in separate administrative and failure domains. Test restoration and failover regularly. Preserve multiple recovery paths for identity, DNS, source code and critical data. Back up infrastructure-as-code and configuration. Set recovery time and recovery point objectives by service criticality. Test loss of a node, region, network provider, administrator account and critical vendor. Maintain customer communications plans for outages and security incidents.

## 9. AI and automation safety

AI agents and automation are untrusted workload identities. Give them no unrestricted root or production access. Use scoped tools, explicit permissions, sandboxing and resource limits. Require human approval for payments, external communications, account suspensions, data deletion, infrastructure exposure and other consequential actions. Validate tool inputs and outputs; treat retrieved documents and external content as untrusted. Log agent identity, model/version, tool calls, authorisation and outcomes. Provide kill switches and credential revocation. Agents must never weaken security controls, alter audit records or grant themselves permissions.

## 10. Governance and accountability

Adopt the NIST Cybersecurity Framework 2.0 lifecycle: Govern, Identify, Protect, Detect, Respond and Recover. Use NIST SP 800-207 as a reference for zero-trust design, adapted to IZAKHONO's actual risks.

Publish security and privacy policies, incident reporting routes, service status, material changes and transparency reporting where appropriate. Protect sensitive operational details that would materially aid attackers, but do not use secrecy to conceal negligence or harm.

Every security exception needs an owner, reason, scope, expiry date, compensating control and review record. No permanent undocumented bypasses.

## 11. Mandatory release and activation gates

A component cannot be called production-ready until ownership and dependencies are documented; threat modelling and privacy/public-safety review are complete; authentication, authorization, tenant isolation and secrets handling are tested; security scanning and code review are complete; logging, alerting, incident response and rollback are operational; backup restoration is demonstrated; critical vulnerabilities are remediated or formally risk-accepted; independent testing is complete for high-risk public-facing services; public claims have current evidence; and an accountable operator accepts responsibility.

## 12. Current status

This document defines the target directive. It does not prove that these controls are implemented, tested, staffed, certified or deployed. Existing FORTRESS and HOST components must be inspected and mapped against these requirements before any compliance or protection claim is made.

**Operating principle:** Own what can responsibly be owned. Verify every dependency. Deny unauthorised access. Protect people first. Detect, contain and recover. Never promise invulnerability.
