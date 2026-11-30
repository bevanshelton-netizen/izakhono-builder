#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)"
RESTORE="$ROOT/products/izakhono-super-cloud/ops/restore-state.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
BIN="$TMP/bin"
mkdir -p "$BIN" "$TMP/backups"
: > "$TMP/identity"
chmod 600 "$TMP/identity"

cat > "$BIN/age" <<'AGE'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$1" == "-d" ]]
while (($#)); do
  if [[ "$1" == "-o" ]]; then shift; OUT="$1"; fi
  shift
done
cp "$AGE_TEST_ARCHIVE" "$OUT"
AGE
cat > "$BIN/docker" <<'DOCKER'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DOCKER_CALL_LOG"
exit 0
DOCKER
chmod +x "$BIN/age" "$BIN/docker"

fail() { echo "FAIL: $*" >&2; exit 1; }
expect_rejected() {
  local label="$1" archive="$2"
  local encrypted="case-$RANDOM.tar.gz.age"
  cp "$archive" "$TMP/backups/$encrypted"
  (cd "$TMP/backups" && sha256sum "$encrypted" > "$encrypted.sha256")
  : > "$TMP/docker.log"
  if PATH="$BIN:$PATH" AGE_TEST_ARCHIVE="$archive" DOCKER_CALL_LOG="$TMP/docker.log" \
    AGE_IDENTITY="$TMP/identity" AGE_RECIPIENT="age1test" BACKUP_FILE="$encrypted" \
    CONFIRM_RESTORE=YES STATE_BACKUP_DIR="$TMP/backups" bash "$RESTORE" >"$TMP/out" 2>&1; then
    fail "$label archive was accepted"
  fi
  if grep -q 'stop node-agent scheduler-engine' "$TMP/docker.log"; then
    fail "$label reached the destructive service-stop stage"
  fi
  echo "PASS: $label rejected before service stop"
}

# Valid-looking state roots are needed before malformed entry cases can be evaluated.
mkdir -p "$TMP/tree/node-agent" "$TMP/tree/scheduler-engine"
printf 'state\n' > "$TMP/tree/node-agent/state.json"
printf 'state\n' > "$TMP/tree/scheduler-engine/state.json"
tar -czf "$TMP/valid.tar.gz" -C "$TMP/tree" node-agent scheduler-engine

# Traversal entry must be rejected before Docker is invoked.
mkdir -p "$TMP/traversal/node-agent" "$TMP/traversal/scheduler-engine"
printf 'x\n' > "$TMP/traversal/node-agent/state"
printf 'x\n' > "$TMP/traversal/scheduler-engine/state"
printf 'escape\n' > "$TMP/escape"
tar -czf "$TMP/traversal.tar.gz" --warning=no-file-changed -C "$TMP/traversal" node-agent scheduler-engine -C "$TMP" escape
expect_rejected "unexpected top-level entry" "$TMP/traversal.tar.gz"

# A symlink in either state tree must be rejected.
mkdir -p "$TMP/link/node-agent" "$TMP/link/scheduler-engine"
printf 'x\n' > "$TMP/link/node-agent/state"
printf 'x\n' > "$TMP/link/scheduler-engine/state"
ln -s /etc/passwd "$TMP/link/node-agent/host-file"
tar -czf "$TMP/link.tar.gz" -C "$TMP/link" node-agent scheduler-engine
expect_rejected "symbolic link" "$TMP/link.tar.gz"


# Hard links and special files (FIFO) are forbidden archive members too.
mkdir -p "$TMP/hardlink/node-agent" "$TMP/hardlink/scheduler-engine"
printf 'linked state\n' > "$TMP/hardlink/node-agent/state"
ln "$TMP/hardlink/node-agent/state" "$TMP/hardlink/node-agent/state-copy"
printf 'scheduler\n' > "$TMP/hardlink/scheduler-engine/state"
tar -czf "$TMP/hardlink.tar.gz" -C "$TMP/hardlink" node-agent scheduler-engine
expect_rejected "hard link" "$TMP/hardlink.tar.gz"

mkdir -p "$TMP/special/node-agent" "$TMP/special/scheduler-engine"
printf 'agent\n' > "$TMP/special/node-agent/state"
printf 'scheduler\n' > "$TMP/special/scheduler-engine/state"
mkfifo "$TMP/special/node-agent/event-pipe"
tar -czf "$TMP/special.tar.gz" -C "$TMP/special" node-agent scheduler-engine
expect_rejected "FIFO special file" "$TMP/special.tar.gz"

# Confirmation and filename validation must fail before any Docker operation.
: > "$TMP/docker.log"
if PATH="$BIN:$PATH" DOCKER_CALL_LOG="$TMP/docker.log" AGE_IDENTITY="$TMP/identity" \
  AGE_RECIPIENT="age1test" BACKUP_FILE="../escape.tar.gz.age" CONFIRM_RESTORE=YES \
  STATE_BACKUP_DIR="$TMP/backups" bash "$RESTORE" >/dev/null 2>&1; then
  fail "path-like backup filename was accepted"
fi
if [[ -s "$TMP/docker.log" ]]; then fail "invalid backup filename invoked Docker"; fi


# Exercise the backup workflow with a fake Docker/age toolchain. No daemon,
# host volumes, credentials, or production services are touched.
BACKUP_SCRIPT="$ROOT/products/izakhono-super-cloud/ops/backup-state.sh"
mkdir -p "$TMP/backup-bin" "$TMP/backup-out"
cat > "$TMP/backup-bin/docker" <<'DOCKER_BACKUP'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '%s\n' "$*" >> "$DOCKER_CALL_LOG"
case " $* " in
  *" ps --services "*) printf '%s\n' "${RUNNING_SERVICES-node-agent
scheduler-engine}" ;;
  *" run --rm --no-deps "*)
    if [[ "${DOCKER_FAIL_RUN:-0}" == "1" ]]; then exit 42; fi
    name=""
    for arg in "$@"; do case "$arg" in BACKUP_NAME=*) name="${arg#BACKUP_NAME=}";; esac; done
    [[ -n "$name" ]]
    mkdir -p "$STATE_BACKUP_DIR/.fake-snapshot/node-agent" "$STATE_BACKUP_DIR/.fake-snapshot/scheduler-engine"
    printf 'agent-state\n' > "$STATE_BACKUP_DIR/.fake-snapshot/node-agent/state"
    printf 'scheduler-state\n' > "$STATE_BACKUP_DIR/.fake-snapshot/scheduler-engine/state"
    tar -czf "$STATE_BACKUP_DIR/$name" -C "$STATE_BACKUP_DIR/.fake-snapshot" node-agent scheduler-engine
    rm -rf "$STATE_BACKUP_DIR/.fake-snapshot"
    ;;
esac
DOCKER_BACKUP
cat > "$TMP/backup-bin/age" <<'AGE_BACKUP'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$1" == "-r" ]]
shift 2
[[ "$1" == "-o" ]]
OUT="$2"
INPUT="$3"
cp "$INPUT" "$OUT"
AGE_BACKUP
chmod +x "$TMP/backup-bin/docker" "$TMP/backup-bin/age"

: > "$TMP/docker-backup.log"
PATH="$TMP/backup-bin:$PATH" DOCKER_CALL_LOG="$TMP/docker-backup.log" \
  RUNNING_SERVICES="node-agent scheduler-engine" STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-success.out"
mapfile -t encrypted_files < <(find "$TMP/backup-out" -maxdepth 1 -type f -name '*.tar.gz.age')
[[ "${#encrypted_files[@]}" -eq 1 ]] || fail "successful backup did not produce exactly one encrypted archive"
encrypted="${encrypted_files[0]}"
[[ -s "$encrypted" && -s "$encrypted.sha256" ]] || fail "encrypted archive or checksum missing"
(cd "$TMP/backup-out" && sha256sum -c "$(basename "$encrypted").sha256" >/dev/null) || fail "backup checksum did not verify"
[[ ! -e "${encrypted%.age}" ]] || fail "plaintext backup was not removed"
grep -q 'start node-agent scheduler-engine' "$TMP/docker-backup.log" || fail "originally running services were not restarted"
echo "PASS: encrypted backup, checksum, plaintext cleanup, and service restart"

# Services that were already stopped must remain stopped after backup.
rm -f "$TMP/docker-backup.log"
PATH="$TMP/backup-bin:$PATH" DOCKER_CALL_LOG="$TMP/docker-backup.log" \
  RUNNING_SERVICES="" STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-stopped.out"
if grep -q ' start ' "$TMP/docker-backup.log"; then
  fail "backup started services that were stopped before the backup"
fi
echo "PASS: pre-stopped services remain stopped"

# A failed snapshot must still restart services that were running beforehand.
rm -f "$TMP/docker-backup.log"
if PATH="$TMP/backup-bin:$PATH" DOCKER_CALL_LOG="$TMP/docker-backup.log" \
  DOCKER_FAIL_RUN=1 STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-failure.out" 2>&1; then
  fail "injected snapshot failure unexpectedly succeeded"
fi
grep -q 'start node-agent scheduler-engine' "$TMP/docker-backup.log" || fail "services were not restarted after snapshot failure"
[[ -z "$(find "$TMP/backup-out" -maxdepth 1 -type f -name '*.tar.gz' -print -quit)" ]] || fail "plaintext archive remained after failed backup"
echo "PASS: backup failure cleanup and service restart"

# Checksum corruption is rejected before decryption or service manipulation.
bad="corrupt-$RANDOM.tar.gz.age"
printf 'tampered' > "$TMP/backups/$bad"
printf '0000000000000000000000000000000000000000000000000000000000000000  %s\n' "$bad" > "$TMP/backups/$bad.sha256"
: > "$TMP/docker.log"
if PATH="$BIN:$PATH" AGE_TEST_ARCHIVE="$TMP/valid.tar.gz" DOCKER_CALL_LOG="$TMP/docker.log" \
  AGE_IDENTITY="$TMP/identity" AGE_RECIPIENT="age1test" BACKUP_FILE="$bad" \
  CONFIRM_RESTORE=YES STATE_BACKUP_DIR="$TMP/backups" bash "$RESTORE" >"$TMP/checksum.out" 2>&1; then
  fail "checksum-corrupted backup was accepted"
fi
if grep -q 'stop node-agent scheduler-engine' "$TMP/docker.log"; then fail "checksum failure reached service stop"; fi
echo "PASS: checksum corruption rejected before restore"

echo "State backup/restore safety tests: PASS"


# Successful restore must restart only services that were running beforehand.
RESTORE_BIN="$TMP/restore-bin"
mkdir -p "$RESTORE_BIN" "$TMP/restore-backups"
cat > "$RESTORE_BIN/docker" <<'DOCKER_RESTORE'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '%s\n' "$*" >> "$DOCKER_CALL_LOG"
case " $* " in
  *" compose version "*) ;;
  *" ps --services "*) printf 'node-agent\n' ;;
  *" run --rm --no-deps "*)
    name=""
    for arg in "$@"; do
      case "$arg" in
        BACKUP_NAME=*) name="${arg#BACKUP_NAME=}" ;;
      esac
    done
    if [[ -n "$name" ]]; then
      mkdir -p "$STATE_BACKUP_DIR/.restore-snapshot/node-agent" "$STATE_BACKUP_DIR/.restore-snapshot/scheduler-engine"
      printf 'agent\n' > "$STATE_BACKUP_DIR/.restore-snapshot/node-agent/state"
      printf 'scheduler\n' > "$STATE_BACKUP_DIR/.restore-snapshot/scheduler-engine/state"
      tar -czf "$STATE_BACKUP_DIR/$name" -C "$STATE_BACKUP_DIR/.restore-snapshot" node-agent scheduler-engine
      rm -rf "$STATE_BACKUP_DIR/.restore-snapshot"
    fi
    ;;
esac
DOCKER_RESTORE
cat > "$RESTORE_BIN/age" <<'AGE_RESTORE'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "$1" == "-d" ]]; then
  while (($#)); do
    if [[ "$1" == "-o" ]]; then shift; OUT="$1"; fi
    shift
  done
  cp "$AGE_TEST_ARCHIVE" "$OUT"
elif [[ "$1" == "-r" ]]; then
  shift 2
  [[ "$1" == "-o" ]]
  OUT="$2"
  INPUT="$3"
  cp "$INPUT" "$OUT"
else
  exit 2
fi
AGE_RESTORE
chmod +x "$RESTORE_BIN/docker" "$RESTORE_BIN/age"
cp "$TMP/valid.tar.gz" "$TMP/restore-backups/restore-source.tar.gz"
: > "$TMP/restore-backups/restore-source.tar.gz.age"
(cd "$TMP/restore-backups" && sha256sum restore-source.tar.gz.age > restore-source.tar.gz.age.sha256)
: > "$TMP/restore-docker.log"
PATH="$RESTORE_BIN:$PATH" AGE_TEST_ARCHIVE="$TMP/restore-backups/restore-source.tar.gz" \
  RUNNING_SERVICES="node-agent" DOCKER_CALL_LOG="$TMP/restore-docker.log" AGE_IDENTITY="$TMP/identity" \
  AGE_RECIPIENT="age1test" BACKUP_FILE="restore-source.tar.gz.age" \
  CONFIRM_RESTORE=YES STATE_BACKUP_DIR="$TMP/restore-backups" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$RESTORE" >"$TMP/restore-success.out"
grep -q 'start node-agent' "$TMP/restore-docker.log" || fail "originally running node-agent was not restarted"
if grep -q 'start node-agent scheduler-engine' "$TMP/restore-docker.log"; then
  fail "restore started scheduler-engine although it was originally stopped"
fi
echo "PASS: restore preserves originally stopped service state"
node-agent\nscheduler-engine' STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-success.out"
mapfile -t encrypted_files < <(find "$TMP/backup-out" -maxdepth 1 -type f -name '*.tar.gz.age')
[[ "${#encrypted_files[@]}" -eq 1 ]] || fail "successful backup did not produce exactly one encrypted archive"
encrypted="${encrypted_files[0]}"
[[ -s "$encrypted" && -s "$encrypted.sha256" ]] || fail "encrypted archive or checksum missing"
(cd "$TMP/backup-out" && sha256sum -c "$(basename "$encrypted").sha256" >/dev/null) || fail "backup checksum did not verify"
[[ ! -e "${encrypted%.age}" ]] || fail "plaintext backup was not removed"
grep -q 'start node-agent scheduler-engine' "$TMP/docker-backup.log" || fail "originally running services were not restarted"
echo "PASS: encrypted backup, checksum, plaintext cleanup, and service restart"

# Services that were already stopped must remain stopped after backup.
rm -f "$TMP/docker-backup.log"
PATH="$TMP/backup-bin:$PATH" DOCKER_CALL_LOG="$TMP/docker-backup.log" \
  RUNNING_SERVICES="" STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-stopped.out"
if grep -q ' start ' "$TMP/docker-backup.log"; then
  fail "backup started services that were stopped before the backup"
fi
echo "PASS: pre-stopped services remain stopped"

# A failed snapshot must still restart services that were running beforehand.
rm -f "$TMP/docker-backup.log"
if PATH="$TMP/backup-bin:$PATH" DOCKER_CALL_LOG="$TMP/docker-backup.log" \
  DOCKER_FAIL_RUN=1 STATE_BACKUP_DIR="$TMP/backup-out" AGE_RECIPIENT="age1test" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$BACKUP_SCRIPT" >"$TMP/backup-failure.out" 2>&1; then
  fail "injected snapshot failure unexpectedly succeeded"
fi
grep -q 'start node-agent scheduler-engine' "$TMP/docker-backup.log" || fail "services were not restarted after snapshot failure"
[[ -z "$(find "$TMP/backup-out" -maxdepth 1 -type f -name '*.tar.gz' -print -quit)" ]] || fail "plaintext archive remained after failed backup"
echo "PASS: backup failure cleanup and service restart"

# Checksum corruption is rejected before decryption or service manipulation.
bad="corrupt-$RANDOM.tar.gz.age"
printf 'tampered' > "$TMP/backups/$bad"
printf '0000000000000000000000000000000000000000000000000000000000000000  %s\n' "$bad" > "$TMP/backups/$bad.sha256"
: > "$TMP/docker.log"
if PATH="$BIN:$PATH" AGE_TEST_ARCHIVE="$TMP/valid.tar.gz" DOCKER_CALL_LOG="$TMP/docker.log" \
  AGE_IDENTITY="$TMP/identity" AGE_RECIPIENT="age1test" BACKUP_FILE="$bad" \
  CONFIRM_RESTORE=YES STATE_BACKUP_DIR="$TMP/backups" bash "$RESTORE" >"$TMP/checksum.out" 2>&1; then
  fail "checksum-corrupted backup was accepted"
fi
if grep -q 'stop node-agent scheduler-engine' "$TMP/docker.log"; then fail "checksum failure reached service stop"; fi
echo "PASS: checksum corruption rejected before restore"

echo "State backup/restore safety tests: PASS"


# Successful restore must restart only services that were running beforehand.
RESTORE_BIN="$TMP/restore-bin"
mkdir -p "$RESTORE_BIN" "$TMP/restore-backups"
cat > "$RESTORE_BIN/docker" <<'DOCKER_RESTORE'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '%s\n' "$*" >> "$DOCKER_CALL_LOG"
case " $* " in
  *" compose version "*) ;;
  *" ps --services "*) printf 'node-agent\n' ;;
  *" run --rm --no-deps "*)
    name=""
    for arg in "$@"; do
      case "$arg" in
        BACKUP_NAME=*) name="${arg#BACKUP_NAME=}" ;;
      esac
    done
    if [[ -n "$name" ]]; then
      mkdir -p "$STATE_BACKUP_DIR/.restore-snapshot/node-agent" "$STATE_BACKUP_DIR/.restore-snapshot/scheduler-engine"
      printf 'agent\n' > "$STATE_BACKUP_DIR/.restore-snapshot/node-agent/state"
      printf 'scheduler\n' > "$STATE_BACKUP_DIR/.restore-snapshot/scheduler-engine/state"
      tar -czf "$STATE_BACKUP_DIR/$name" -C "$STATE_BACKUP_DIR/.restore-snapshot" node-agent scheduler-engine
      rm -rf "$STATE_BACKUP_DIR/.restore-snapshot"
    fi
    ;;
esac
DOCKER_RESTORE
cat > "$RESTORE_BIN/age" <<'AGE_RESTORE'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "$1" == "-d" ]]; then
  while (($#)); do
    if [[ "$1" == "-o" ]]; then shift; OUT="$1"; fi
    shift
  done
  cp "$AGE_TEST_ARCHIVE" "$OUT"
elif [[ "$1" == "-r" ]]; then
  shift 2
  [[ "$1" == "-o" ]]
  OUT="$2"
  INPUT="$3"
  cp "$INPUT" "$OUT"
else
  exit 2
fi
AGE_RESTORE
chmod +x "$RESTORE_BIN/docker" "$RESTORE_BIN/age"
cp "$TMP/valid.tar.gz" "$TMP/restore-backups/restore-source.tar.gz"
: > "$TMP/restore-backups/restore-source.tar.gz.age"
(cd "$TMP/restore-backups" && sha256sum restore-source.tar.gz.age > restore-source.tar.gz.age.sha256)
: > "$TMP/restore-docker.log"
PATH="$RESTORE_BIN:$PATH" AGE_TEST_ARCHIVE="$TMP/restore-backups/restore-source.tar.gz" \
  DOCKER_CALL_LOG="$TMP/restore-docker.log" AGE_IDENTITY="$TMP/identity" \
  AGE_RECIPIENT="age1test" BACKUP_FILE="restore-source.tar.gz.age" \
  CONFIRM_RESTORE=YES STATE_BACKUP_DIR="$TMP/restore-backups" \
  SUPER_CLOUD_ADMIN_TOKEN="ci-only-token" bash "$RESTORE" >"$TMP/restore-success.out"
grep -q 'start node-agent' "$TMP/restore-docker.log" || fail "originally running node-agent was not restarted"
if grep -q 'start node-agent scheduler-engine' "$TMP/restore-docker.log"; then
  fail "restore started scheduler-engine although it was originally stopped"
fi
echo "PASS: restore preserves originally stopped service state"
