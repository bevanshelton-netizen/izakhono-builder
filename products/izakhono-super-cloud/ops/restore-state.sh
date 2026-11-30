#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/products/izakhono-super-cloud/engines/docker-compose.engines.yml"
BACKUP_DIR="$ROOT_DIR/backups/super-cloud"
if printenv STATE_BACKUP_DIR >/dev/null 2>&1; then BACKUP_DIR="$(printenv STATE_BACKUP_DIR)"; fi

: "${AGE_IDENTITY:?Set AGE_IDENTITY to the private age identity file}"
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT so a pre-restore safety backup can be made}"
: "${BACKUP_FILE:?Set BACKUP_FILE to the encrypted backup filename}"
: "${CONFIRM_RESTORE:?Set CONFIRM_RESTORE=YES to confirm the destructive restore}"
if [[ "$CONFIRM_RESTORE" != "YES" ]]; then
  echo "Restore cancelled: CONFIRM_RESTORE must equal YES" >&2
  exit 1
fi
if [[ "$BACKUP_FILE" == */* || "$BACKUP_FILE" == *..* || "$BACKUP_FILE" != *.tar.gz.age ]]; then
  echo "BACKUP_FILE must be a basename ending in .tar.gz.age" >&2
  exit 1
fi
[[ -r "$AGE_IDENTITY" ]] || { echo "AGE_IDENTITY is not readable" >&2; exit 1; }
command -v age >/dev/null 2>&1 || { echo "age is required on the operator host" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required on the operator host" >&2; exit 1; }
: "${SUPER_CLOUD_ADMIN_TOKEN:=state-ops-placeholder}"
export SUPER_CLOUD_ADMIN_TOKEN
docker compose version >/dev/null

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
BACKUP_DIR="$(cd -- "$BACKUP_DIR" && pwd)"
export STATE_BACKUP_DIR="$BACKUP_DIR"
ENCRYPTED="$BACKUP_DIR/$BACKUP_FILE"
CHECKSUM="$ENCRYPTED.sha256"
[[ -s "$ENCRYPTED" && -s "$CHECKSUM" ]] || { echo "Backup or checksum file is missing" >&2; exit 1; }
(cd "$BACKUP_DIR" && sha256sum -c "$(basename "$CHECKSUM")")

RESTORE_NAME=".restore-$$.tar.gz"
RESTORE_TAR="$BACKUP_DIR/$RESTORE_NAME"
RESTORE_OK=0
SERVICES_STOPPED=0
cleanup() {
  rm -f "$RESTORE_TAR"
  if [[ "$SERVICES_STOPPED" == "1" && "$RESTORE_OK" == "1" ]]; then
    docker compose -f "$COMPOSE_FILE" start node-agent scheduler-engine
  elif [[ "$SERVICES_STOPPED" == "1" ]]; then
    echo "Restore did not complete; node-agent and scheduler-engine remain stopped for safe recovery." >&2
  fi
}
trap cleanup EXIT

age -d -i "$AGE_IDENTITY" -o "$RESTORE_TAR" "$ENCRYPTED"
tar -tzf "$RESTORE_TAR" >/dev/null
ARCHIVE_ENTRIES="$(tar -tzf "$RESTORE_TAR")"
if printf '%s\n' "$ARCHIVE_ENTRIES" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  echo "Unsafe archive path detected" >&2
  exit 1
fi
# Only the two expected state trees may be restored; reject unexpected top-level paths.
if printf '%s\n' "$ARCHIVE_ENTRIES" | grep -Ev '^(node-agent|scheduler-engine)(/.*)?

# Preserve the current state before any destructive operation.
AGE_RECIPIENT="$AGE_RECIPIENT" STATE_BACKUP_DIR="$BACKUP_DIR" bash "$SCRIPT_DIR/backup-state.sh"

docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
SERVICES_STOPPED=1

docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "RESTORE_NAME=$RESTORE_NAME" state-ops \
  'mkdir -p /tmp/restore &&
   tar --no-same-owner --no-same-permissions -xzf "/backups/$RESTORE_NAME" -C /tmp/restore &&
   test -d /tmp/restore/node-agent &&
   test -d /tmp/restore/scheduler-engine &&
   test "$(find /tmp/restore -mindepth 1 -maxdepth 1 -type d | wc -l)" -eq 2 &&
   ! find /tmp/restore -type l -print -quit | grep -q . &&
   ! find /tmp/restore -type f -links +1 -print -quit | grep -q . &&
   ! find /tmp/restore -mindepth 1 ! -type d ! -type f -print -quit | grep -q . &&
   find /node-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   find /scheduler-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   cp -a /tmp/restore/node-agent/. /node-state/ &&
   cp -a /tmp/restore/scheduler-engine/. /scheduler-state/ &&
   chown -R 10001:10001 /node-state /scheduler-state'

RESTORE_OK=1
echo "State restored from $BACKUP_FILE. Services will now be restarted."
 | grep -q .; then
  echo "Unexpected path in state archive" >&2
  exit 1
fi
printf '%s\n' "$ARCHIVE_ENTRIES" | grep -Eq '^node-agent/?

# Preserve the current state before any destructive operation.
AGE_RECIPIENT="$AGE_RECIPIENT" STATE_BACKUP_DIR="$BACKUP_DIR" bash "$SCRIPT_DIR/backup-state.sh"

docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
SERVICES_STOPPED=1

docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "RESTORE_NAME=$RESTORE_NAME" state-ops \
  'mkdir -p /tmp/restore &&
   tar -xzf "/backups/$RESTORE_NAME" -C /tmp/restore &&
   test -d /tmp/restore/node-agent &&
   test -d /tmp/restore/scheduler-engine &&
   find /node-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   find /scheduler-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   cp -a /tmp/restore/node-agent/. /node-state/ &&
   cp -a /tmp/restore/scheduler-engine/. /scheduler-state/ &&
   chown -R 10001:10001 /node-state /scheduler-state'

RESTORE_OK=1
echo "State restored from $BACKUP_FILE. Services will now be restarted."

printf '%s\n' "$ARCHIVE_ENTRIES" | grep -Eq '^scheduler-engine/?

# Preserve the current state before any destructive operation.
AGE_RECIPIENT="$AGE_RECIPIENT" STATE_BACKUP_DIR="$BACKUP_DIR" bash "$SCRIPT_DIR/backup-state.sh"

docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
SERVICES_STOPPED=1

docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "RESTORE_NAME=$RESTORE_NAME" state-ops \
  'mkdir -p /tmp/restore &&
   tar -xzf "/backups/$RESTORE_NAME" -C /tmp/restore &&
   test -d /tmp/restore/node-agent &&
   test -d /tmp/restore/scheduler-engine &&
   find /node-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   find /scheduler-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   cp -a /tmp/restore/node-agent/. /node-state/ &&
   cp -a /tmp/restore/scheduler-engine/. /scheduler-state/ &&
   chown -R 10001:10001 /node-state /scheduler-state'

RESTORE_OK=1
echo "State restored from $BACKUP_FILE. Services will now be restarted."


# Preserve the current state before any destructive operation.
AGE_RECIPIENT="$AGE_RECIPIENT" STATE_BACKUP_DIR="$BACKUP_DIR" bash "$SCRIPT_DIR/backup-state.sh"

docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
SERVICES_STOPPED=1

docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "RESTORE_NAME=$RESTORE_NAME" state-ops \
  'mkdir -p /tmp/restore &&
   tar -xzf "/backups/$RESTORE_NAME" -C /tmp/restore &&
   test -d /tmp/restore/node-agent &&
   test -d /tmp/restore/scheduler-engine &&
   find /node-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   find /scheduler-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   cp -a /tmp/restore/node-agent/. /node-state/ &&
   cp -a /tmp/restore/scheduler-engine/. /scheduler-state/ &&
   chown -R 10001:10001 /node-state /scheduler-state'

RESTORE_OK=1
echo "State restored from $BACKUP_FILE. Services will now be restarted."
