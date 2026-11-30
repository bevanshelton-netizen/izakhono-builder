# IZAKHONO Owned Host Enrollment and Runtime Certification Runbook

**Status:** Operational procedure; no host is currently certified by this document.  
**Scope:** Enrolling an approved cloud execution host for NODE01 software and the IZAKHONO runtime fabric.  
**Cost policy:** No paid compute, storage, networking, DNS, certificate, backup, or support resource may be created without explicit owner approval.

## 1. Current known state

- NODE01 is software. It is not a physical machine or hostname.
- The HOST control-plane software and its CI/container smoke tests have passed.
- No SentinelX execution host was enrolled at the last verification.
- The Contabo VPS-01 inventory entry is PROVISIONABLE, not a running or verified host.
- Therefore runtime execution, NODE01-to-HOST connectivity, and production deployment remain BLOCKED.

Update this section only from fresh tool evidence. Do not infer a running host from a repository entry, CI result, provider order, or DNS record.

## 2. Host selection: zero-cost first, approval before spend

Evaluate candidate execution capacity against every requirement below before enrollment:

1. The user can control the host account, operating system, administrator access, and recovery path.
2. The host can run the approved OCI container image or documented native runtime.
3. Persistent storage is available for required state, with backup and restore under IZAKHONO control.
4. Networking, stable endpoint, ports, firewall controls, and TLS termination are workable.
5. Any free allowance explicitly permits the intended workload and has acceptable sleep, expiry, eviction, bandwidth, storage, and usage limits.
6. The host can run continuously enough for the intended service-level objective; a free trial or promotional credit is not persistent zero-cost capacity.
7. Data location, privacy, security, acceptable-use terms, and account recovery are acceptable.
8. The workload can be exported and moved without proprietary build/runtime dependencies.

Record provider, plan, region, resource limits, persistence/uptime restrictions, account owner, estimated recurring cost, and exit procedure. If any cost or term is unclear, mark the candidate NOT_APPROVED; do not create it.

No-cost does not automatically mean production-suitable. If no candidate satisfies the requirements, keep the system BLOCKED and present the exact gap for owner decision rather than silently selecting a paid service.

## 3. Enrollment prerequisites

Before requesting an enrollment token:

- [ ] Owner has approved the named provider, plan, region, estimated recurring cost (including zero), and workload.
- [ ] Host exists and is reachable by its approved management channel.
- [ ] OS is supported and patched; time synchronization is active.
- [ ] Dedicated non-root service identity exists.
- [ ] Firewall exposes only explicitly required ports.
- [ ] Persistent data path and backup destination are configured.
- [ ] Container image/release digest is known and verified.
- [ ] NODE01 authentication token is generated and stored in the host secret manager; never commit or paste it into chat/logs.
- [ ] Host inventory record contains unique host ID, provider instance ID, region, OS, endpoint classification, owner, and review date.

Enrollment tokens must be short-lived, single-use where supported, scoped to the intended host, and revoked after successful enrollment or suspected exposure.

## 4. Enrollment and connectivity verification

1. Request an enrollment token only after all prerequisites and owner approval pass.
2. Install the approved SentinelX agent using its official, verified installation procedure.
3. Enroll the host with the issued token; do not place tokens in shell history, source control, or screenshots.
4. Confirm the host appears in the enrolled-host inventory with expected identity and active status.
5. Verify management heartbeat and authenticated control-plane connectivity.
6. Verify NODE01 can reach the HOST runtime endpoint over TLS and authenticate using the runtime token.
7. Verify health endpoint, service identity, release digest, and node ID. A generic HTTP 200 is insufficient.
8. Run non-production BUILD and TEST jobs first. Confirm logs, exit codes, resource limits, and cleanup.
9. Test a controlled failure and recovery without customer traffic or production data.
10. Capture timestamped evidence, redact secrets, and record operator/approver.

If any identity, authentication, health, release, or persistence check fails, stop and mark the host QUARANTINED. Do not route production traffic.

## 5. Certification states

| State | Meaning |
|---|---|
| PROPOSED | Candidate identified; no resource creation authorized |
| APPROVED | Owner approved exact provider/plan/cost and scope |
| PROVISIONED | Host exists; not yet trusted |
| ENROLLED | Host agent authenticated and inventory identity verified |
| TESTED | Non-production workload and recovery checks passed |
| CERTIFIED | Security, persistence, release identity, monitoring, backup/restore and failover gates passed |
| LIVE_VERIFIED | Separate production release, DNS/TLS, public smoke, rollback and owner approval gates passed |
| QUARANTINED | Verification failed or trust is uncertain |
| RETIRED | Credentials revoked, traffic removed, data disposition recorded |

No state transition may be inferred. Each transition requires its evidence record.

## 6. Minimum evidence record

Record the following in the protected operations evidence store (never in public repository files if it exposes endpoints or sensitive topology):

- host inventory ID and provider instance ID;
- provider, plan, region and approved cost ceiling;
- OS/image and agent versions;
- enrollment timestamp and last heartbeat;
- NODE01/HOST endpoint identity and TLS verification result;
- runtime release/build digest and schema compatibility;
- health and non-production job results;
- resource limits and persistence mount verification;
- backup and restore test IDs/timestamps;
- failover/recovery test results;
- security review and unresolved risks;
- approver identity and approval timestamp;
- evidence expiry/revalidation date.

Public repository documentation may contain schemas and redacted examples only. Never commit tokens, private IPs, public management endpoints, customer data, or raw operational logs.

## 7. Production gate

Production remains blocked until all applicable evidence is fresh and independently checked:

- [ ] Approved and enrolled execution host(s)
- [ ] NODE01-to-HOST authenticated connectivity
- [ ] Approved immutable application release running
- [ ] Health and release identity verified
- [ ] Persistent state, backup and restore verified
- [ ] Security controls and secret handling verified
- [ ] Monitoring and alerting operational
- [ ] Failure isolation and recovery/failover tested
- [ ] DNS and TLS verified
- [ ] Public application smoke tests pass
- [ ] Rollback procedure rehearsed and available
- [ ] Separate owner approval for production cutover

A single host may support a controlled development/pilot environment if explicitly approved, but it does not satisfy a four-node high-availability claim. Do not label NODE01–NODE04 live until the actual quorum/failover policy is evidenced.

## 8. Stop conditions

Stop immediately if the plan incurs unapproved cost, provider terms prohibit the workload, host identity is uncertain, credentials are exposed, persistence is ephemeral, health/release identity is stale, backups cannot be restored, or the runtime depends on a prohibited hosting platform.

Do not solve a failed gate by weakening authentication, disabling TLS, exposing management ports, skipping backups, or declaring a simulated test to be production evidence.
