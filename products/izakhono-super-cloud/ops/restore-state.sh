#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/products/izakhono-super-cloud/engines/docker-compose.engines.yml"
BACKUP_DIR="${STATE_BACKUP_DIR:-$ROOT_DIR/backups/super-cloud}"

: "${AGE_IDENTITY:?Set AGE_IDENTITY to the private age identity file}"
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT so a pre-restore safety backup can be made}"
: "${BACKUP_FILE:?Set BACKUP_FILE to the encrypted backup filename}"
: "${CONFIRM_RESTORE:?Set CONFIRM_RESTORE=YES to confirm the destructive restore}"
[[ "$CONFIRM_RESTORE" == "YES" ]] || { echo "Restore cancelled: CONFIRM_RESTORE must equal YES" >&2; exit 1; }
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

# Preserve the operator's original service state across a restore.
RUNNING_SERVICES=()
while IFS= read -r service; do
  case "$service" in
    node-agent|scheduler-engine) RUNNING_SERVICES+=("$service") ;;
  esac
done < <(docker compose -f "$COMPOSE_FILE" ps --services --filter status=running)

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
  if [[ "$SERVICES_STOPPED" == "1" && "$RESTORE_OK" == "1" && ${#RUNNING_SERVICES[@]} -gt 0 ]]; then
    docker compose -f "$COMPOSE_FILE" start "${RUNNING_SERVICES[@]}"
  elif [[ "$SERVICES_STOPPED" == "1" ]]; then
    echo "Restore did not complete; node-agent and scheduler-engine remain stopped for safe recovery." >&2
  fi
}
trap cleanup EXIT

age -d -i "$AGE_IDENTITY" -o "$RESTORE_TAR" "$ENCRYPTED"
python3 "$SCRIPT_DIR/validate-state-archive.py" "$RESTORE_TAR"


# Preserve current state before the destructive restore.
AGE_RECIPIENT="$AGE_RECIPIENT" STATE_BACKUP_DIR="$BACKUP_DIR" bash "$SCRIPT_DIR/backup-state.sh"

docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
SERVICES_STOPPED=1

docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "RESTORE_NAME=$RESTORE_NAME" state-ops \
  'RESTORE_DIR="/backups/.restore-$RESTORE_NAME";
   trap '\''rm -rf "$RESTORE_DIR"'\'' EXIT;
   mkdir -p "$RESTORE_DIR" &&
   tar --no-same-owner --no-same-permissions -xzf "/backups/$RESTORE_NAME" -C "$RESTORE_DIR" &&
   test -d "$RESTORE_DIR/node-agent" &&
   test -d "$RESTORE_DIR/scheduler-engine" &&
   test "$(find "$RESTORE_DIR" -mindepth 1 -maxdepth 1 -type d | wc -l)" -eq 2 &&
   ! find "$RESTORE_DIR" -type l -print -quit | grep -q . &&
   ! find "$RESTORE_DIR" -type f -links +1 -print -quit | grep -q . &&
   ! find "$RESTORE_DIR" -mindepth 1 ! -type d ! -type f -print -quit | grep -q . &&
   find /node-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   find /scheduler-state -mindepth 1 -maxdepth 1 -exec rm -rf {} + &&
   cp -a "$RESTORE_DIR/node-agent/." /node-state/ &&
   cp -a "$RESTORE_DIR/scheduler-engine/." /scheduler-state/ &&
   chown -R 10001:10001 /node-state /scheduler-state'

RESTORE_OK=1
echo "State restored from $BACKUP_FILE. Services will now be restarted."
