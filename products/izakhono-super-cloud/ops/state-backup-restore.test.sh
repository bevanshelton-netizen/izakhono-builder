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

# Confirmation and filename validation must fail before any Docker operation.
: > "$TMP/docker.log"
if PATH="$BIN:$PATH" DOCKER_CALL_LOG="$TMP/docker.log" AGE_IDENTITY="$TMP/identity" \
  AGE_RECIPIENT="age1test" BACKUP_FILE="../escape.tar.gz.age" CONFIRM_RESTORE=YES \
  STATE_BACKUP_DIR="$TMP/backups" bash "$RESTORE" >/dev/null 2>&1; then
  fail "path-like backup filename was accepted"
fi
if [[ -s "$TMP/docker.log" ]]; then fail "invalid backup filename invoked Docker"; fi

echo "State backup/restore safety tests: PASS"
