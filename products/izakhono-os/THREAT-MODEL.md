# IZAKHONO CORE OS — Threat Model and Security Gates

Status: engineering baseline; not a security certification or proof of implementation.

## 1. Security objectives

Protect customer devices, identity, data, communications, software supply chain and recovery paths. Preserve user control and privacy. Make security properties testable and disclose limitations.

## 2. Assets to protect

- Local files, credentials, passkeys, encryption keys and recovery material.
- OS boot chain, kernel, system services, package manager and update metadata.
- Browser sessions, cookies, downloads, extensions and site permissions.
- DNS and network configuration, VPN credentials and connectivity metadata.
- Cloud sync, backup contents, account sessions and device registration.
- Application catalogue signing keys, build credentials, source repositories and release artifacts.
- OEM firmware, UEFI settings, TPM state, device drivers and recovery partitions.
- Security logs, diagnostics, support bundles and vulnerability reports.

## 3. Trust boundaries

1. Physical device and firmware ↔ bootloader and operating system.
2. Kernel and privileged services ↔ unprivileged applications.
3. Browser process/site ↔ operating system and local files.
4. Device ↔ local network, public internet and DNS resolver.
5. Device ↔ IZAKHONO identity, cloud and update services.
6. Source repository/build environment ↔ signing and release infrastructure.
7. IZAKHONO ↔ OEM/ODM manufacturing, firmware and support operations.
8. Customer data ↔ support personnel and approved subprocessors.

Every boundary must have an explicit authentication, authorization, encryption, logging and failure policy.

## 4. Threat actors and abuse cases

- Opportunistic malware, phishing operators and malicious websites.
- Malicious or compromised applications and browser extensions.
- Stolen devices, weak passwords, session theft and social engineering.
- Rogue local users, compromised administrator accounts and insider misuse.
- Compromised dependencies, build runners, package mirrors or signing credentials.
- Malicious updates, rollback attacks and tampered recovery media.
- Network attackers, DNS manipulation, rogue Wi-Fi and traffic interception.
- Compromised OEM firmware, supply-chain substitution or unauthorized factory imaging.
- Cloud account compromise, exposed backups and insecure support workflows.
- Denial of service, destructive malware and accidental data loss.

## 5. Required controls

### Boot, firmware and platform
- Document UEFI Secure Boot support and key ownership; test supported configurations.
- Use TPM-backed capabilities where available; do not require cloud connectivity for local boot.
- Maintain a supported-hardware matrix and firmware update responsibility register.
- Verify signed boot and update artifacts; define anti-rollback and recovery behavior.
- Never flash firmware or alter a customer's boot configuration without explicit approval.

### OS and applications
- Minimize privileged services and default-open ports.
- Enforce least privilege, application sandboxing and explicit permission prompts.
- Use signed repositories/packages and cryptographic verification.
- Produce an SBOM for every release; track dependency versions and known vulnerabilities.
- Test updates, rollback, recovery and interrupted-power scenarios.
- Keep security updates enabled; define supported release windows and end-of-life notices.

### Browser and network
- Use a maintained upstream browser engine; do not create a rendering engine for v1.
- Enable site/process isolation, sandboxing, safe browsing/download protections and permission controls.
- Use DNSSEC validation and encrypted DNS where supported; make resolver choice visible and changeable.
- Do not silently intercept TLS or install covert root certificates.
- Do not upload browsing history, prompts, files or diagnostics by default.

### Identity and data
- Prefer passkeys/WebAuthn and support hardware security keys.
- Protect secrets in OS credential storage; encrypt supported local storage and backups.
- Provide account recovery without hidden backdoors.
- Make sync opt-in, explain data flows and provide export/deletion paths.
- Never log passwords, private keys, recovery codes or document contents.

### Build and release
- Separate development, test, signing and production credentials.
- Use protected branches, code review, reproducible or attestable builds where feasible, and signed artifacts.
- Restrict release-signing access; maintain key rotation and emergency revocation procedures.
- Scan dependencies and containers; retain build provenance and release records.
- Establish a coordinated vulnerability disclosure policy and incident response process.

## 6. Privacy threat controls

- No advertising identifiers, behavioural profiling or sale of personal data.
- No silent telemetry or background content upload.
- Diagnostics are opt-in, scoped, previewable and redacted.
- Network protections disclose what is blocked and why; provide an appeal/override path.
- No mandatory cloud identity for basic local computer use.
- Publish a data inventory, retention schedule, subprocessors and deletion procedure before hosted services launch.

## 7. Release acceptance gates

A release cannot be called production-ready until applicable gates pass:

1. Threat model reviewed and risks assigned owners.
2. Supported hardware and firmware configurations documented.
3. Automated source, dependency, secret and package checks pass.
4. SBOM and release provenance generated.
5. Signed image and update verification tested.
6. Install, upgrade, rollback, recovery and offline operation tested.
7. Browser isolation, permissions, DNS behavior and privacy assertions tested.
8. Accessibility and usability checks completed.
9. Independent security review completed for the intended release scope.
10. Known issues, support window, vulnerability contact and incident process published.

## 8. Incident response

Maintain severity levels, an on-call owner, customer notification criteria, emergency update process, signing-key compromise procedure, rollback plan and post-incident review. Do not suppress or silently rewrite security advisories.

## 9. Open decisions

- Supported CPU architectures and exact v1 hardware list.
- Secure Boot key-management model and TPM requirements.
- Browser engine and update cadence.
- DNS resolver choices, hosting location and privacy policy.
- Cloud identity and backup architecture.
- Security support period and vulnerability response SLA.
- Independent assessor and penetration-test scope.

## 10. Status vocabulary

A control is **specified** when documented, **implemented** when present in source, **tested** when evidence exists, and **independently assessed** only after a qualified external review. Documentation alone is not proof of protection.
