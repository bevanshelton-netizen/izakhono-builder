# IZAKHONO Node Agent Protocol v1

## Purpose

Provide a narrow, authenticated bridge between the Control Centre job orchestrator and an approved execution host. The agent reports host facts and executes only registered operations. It is not a remote shell and does not accept natural-language commands.

## Trust model

- Each agent is enrolled to one execution-host identity and one environment.
- Enrollment is initiated by an owner-authorized process and uses a single-use, short-lived bootstrap credential.
- Bootstrap credentials are exchanged for a unique agent identity and certificate; bootstrap material is invalidated after enrollment.
- Agent-to-control-plane traffic uses mutually authenticated TLS. Certificates are scoped, revocable and rotated.
- Agents reject unknown control-plane identities, expired commands, replayed command IDs and mismatched host bindings.
- No shared fleet-wide root password or reusable universal enrollment token.
- Secret values are not returned to the console, AI agent, or ordinary operation output.

## Agent responsibilities

1. Report a signed heartbeat containing agent ID, host identity, OS/architecture, agent version, observed time and supported capability set.
2. Run read-only host preflight checks.
3. Report service health and resource summaries with timestamps and source identifiers.
4. Pull approved immutable release artifacts by digest.
5. Execute a versioned allowlisted operation only after validating its signed job envelope and local policy.
6. Return bounded, redacted results and verification evidence.
7. Support cancellation and safe rollback only for operations that declare those capabilities.

## Job envelope

Every command contains:

- `jobId`: globally unique immutable ID;
- `idempotencyKey`: unique per intended mutation;
- `issuedAt` and `expiresAt`;
- `agentId` and `executionHostId`;
- `environment` and `targetResource`;
- `operationType` and schema version;
- typed `parameters` validated against a registered schema;
- `releaseDigest` for deployment actions;
- `approvalId` and policy decision reference for gated actions;
- signature and key identifier.

An agent rejects an expired, unsigned, replayed, malformed or incorrectly targeted job.

## Initial allowlist

### Read-only
- `host.preflight`
- `host.facts`
- `service.health`
- `service.status`
- `resource.summary`
- `release.current`

### Controlled mutation (not enabled in read-only MVP)
- `release.stage`
- `release.activate`
- `service.restart`
- `backup.create`
- `backup.verify`

Each operation has an explicit schema, timeout, resource scope, required role, risk class, idempotency behaviour, verification routine and rollback semantics. Any unregistered operation is rejected.

## Prohibited

- Arbitrary shell, PowerShell, SQL or script text received from the network.
- Browser-to-host direct connections.
- Commands without an authenticated owner/job identity and policy decision.
- Secret export, interactive credential prompts or unredacted environment dumps.
- Package installation, firewall changes, user creation, privilege escalation, DNS mutation, destructive storage operations or production activation through generic catch-all commands.
- Treating a CI runner or developer workstation as a production execution host.

## Evidence and audit

Agent results include job ID, host identity, operation, start/end timestamps, exit classification, bounded redacted output, observed state, evidence hash and agent signature. The control plane stores the event in an append-only audit stream. Missing or invalid evidence means the operation remains unverified.

## Offline and compromise behaviour

- Heartbeat expiry marks the agent unavailable; it does not infer that the host is healthy.
- Revocation immediately blocks new jobs and causes the agent to reject control-plane requests.
- Re-enrollment requires owner authorization and a fresh single-use bootstrap.
- An agent must fail closed if policy, certificate validation, clock validity or job signature checks fail.
