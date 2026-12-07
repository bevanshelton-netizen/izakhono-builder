# NODE01 state backup and restore runbook

This runbook applies to the IZAKHONO Super Cloud node-agent and scheduler state volumes.

## Safety boundary

- Run these commands only on the commissioned NODE01 host, from a reviewed checkout of this repository.
- Do not run a restore as a routine health check. It is a destructive state replacement.
- Confirm the target host, the backup filename, and the recovery window with the responsible operator before proceeding.
- Keep the encrypted backup and its checksum together. Store a separate copy outside the host before a recovery operation.
- Keep the private age identity outside the repository and outside the backup directory. Restrict its permissions and access.
- Do not use the CI fake age keys, placeholder admin token, or test Docker stubs in an operational environment.
- A successful CI simulation is not evidence of a real host backup, successful restore, or production readiness.

## Requirements

- A commissioned host with the intended Super Cloud Compose stack and persistent state volumes.
- Docker Engine and the Docker Compose plugin.
- `age` and Python 3 installed on the operator host.
- An age public recipient for backup encryption and the matching private identity for restore.
- A protected operator shell with the correct Compose environment and admin token.
- Sufficient free disk space for a temporary plaintext archive and the encrypted backup.

## Create an encrypted backup

Set the public recipient and a protected backup directory, then run:

```bash
export AGE_RECIPIENT='age1...'
export STATE_BACKUP_DIR='/protected/path/super-cloud-backups'
bash products/izakhono-super-cloud/ops/backup-state.sh
```

The script stops the node-agent and scheduler while taking a consistent snapshot. It stages the snapshot on the protected backup filesystem (not a size-limited memory filesystem), validates the archive member paths and file types, encrypts the archive, writes a SHA-256 checksum, removes the plaintext archive, and restores the original running/stopped state of those services on normal completion or handled failure.

Verify that the resulting `.tar.gz.age` and matching `.sha256` files exist, are readable only by the intended operator, and have been copied to protected off-host storage. Record the backup filename and timestamp in the recovery log.

## Restore procedure

1. Confirm the exact host and state volumes being restored. Confirm that the chosen backup is the intended recovery point.
2. Ensure the encrypted backup and its matching checksum are present in the configured backup directory.
3. Ensure the private age identity is readable only by the intended operator.
4. Schedule downtime. Do not restore while workloads or other operators are changing node state.
5. Run the restore with explicit confirmation:

```bash
export AGE_IDENTITY='/protected/path/age-identity.txt'
export AGE_RECIPIENT='age1...'
export STATE_BACKUP_DIR='/protected/path/super-cloud-backups'
export BACKUP_FILE='izakhono-state-YYYYMMDDTHHMMSSZ-PID.tar.gz.age'
export CONFIRM_RESTORE='YES'
bash products/izakhono-super-cloud/ops/restore-state.sh
```

The restore verifies the checksum and archive structure before destructive changes, creates an encrypted safety backup of current state, then stops services and replaces the two state trees. If restore fails after services are stopped, they are deliberately left stopped for operator-led recovery.

## Post-restore verification

- Confirm the command completed and the expected service state was restored.
- Inspect node-agent and scheduler logs for startup, state-load, and migration errors.
- Verify authenticated NODE01 heartbeat freshness and the control-plane readiness checks.
- Verify that persisted scheduler plans and audit/state records are present and internally consistent.
- Run a controlled non-production workload and verify dispatch/terminal status before allowing normal workload admission.
- Record the backup identifier, restore start/end times, operator, observed errors, and verification evidence.

## Recovery limitations and evidence status

CI tests use isolated temporary directories and fake `docker`/`age` commands. They include a crafted `../` traversal member, symlink, hard link, FIFO/special-file, unexpected-root, and checksum-corruption cases. They exercise backup encryption/checksum handling, plaintext cleanup, service restart on backup success/failure, and rejection of invalid restore inputs before destructive service-stop operations. They do not exercise a real Docker daemon, real encrypted age keys, live persistent volumes, or a real host restore.

**No real NODE01 backup/restore drill has yet been completed.** Do not mark disaster recovery verified or production-ready until a commissioned host has completed and documented a real restore drill.
