#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/products/izakhono-super-cloud/engines/docker-compose.engines.yml"
BACKUP_DIR="${STATE_BACKUP_DIR:-$ROOT_DIR/backups/super-cloud}"

: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to the public age recipient key}"
command -v age >/dev/null 2>&1 || { echo "age is required on the operator host" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required on the operator host" >&2; exit 1; }
: "${SUPER_CLOUD_ADMIN_TOKEN:=state-ops-placeholder}"
export SUPER_CLOUD_ADMIN_TOKEN
docker compose version >/dev/null

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
BACKUP_DIR="$(cd -- "$BACKUP_DIR" && pwd)"
export STATE_BACKUP_DIR="$BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_NAME="izakhono-state-$STAMP-$$.tar.gz"
PLAIN="$BACKUP_DIR/$BACKUP_NAME"
ENCRYPTED="$PLAIN.age"
# Preserve the operator's original service state. A backup must not start
# services that were intentionally stopped before the operation.
RUNNING_SERVICES=()
while IFS= read -r service; do
  case "$service" in
    node-agent|scheduler-engine) RUNNING_SERVICES+=("$service") ;;
  esac
done < <(docker compose -f "$COMPOSE_FILE" ps --services --filter status=running)

STOP_ATTEMPTED=0
cleanup() {
  local status=$?
  rm -f "$PLAIN"
  if [[ "$STOP_ATTEMPTED" == "1" && ${#RUNNING_SERVICES[@]} -gt 0 ]]; then
    docker compose -f "$COMPOSE_FILE" start "${RUNNING_SERVICES[@]}" || status=$?
  fi
  return "$status"
}
trap cleanup EXIT

STOP_ATTEMPTED=1
docker compose -f "$COMPOSE_FILE" stop node-agent scheduler-engine
docker compose -f "$COMPOSE_FILE" run --rm --no-deps \
  -e "BACKUP_NAME=$BACKUP_NAME" state-ops \
  'SNAPSHOT_DIR="/backups/.snapshot-$BACKUP_NAME";
   trap '\''rm -rf "$SNAPSHOT_DIR"'\'' EXIT;
   mkdir -p "$SNAPSHOT_DIR/node-agent" "$SNAPSHOT_DIR/scheduler-engine" &&
   cp -a /node-state/. "$SNAPSHOT_DIR/node-agent/" &&
   cp -a /scheduler-state/. "$SNAPSHOT_DIR/scheduler-engine/" &&
   tar -czf "/backups/$BACKUP_NAME" -C "$SNAPSHOT_DIR" node-agent scheduler-engine'

python3 "$SCRIPT_DIR/validate-state-archive.py" "$PLAIN"
age -r "$AGE_RECIPIENT" -o "$ENCRYPTED" "$PLAIN"
test -s "$ENCRYPTED"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$ENCRYPTED")" > "$(basename "$ENCRYPTED").sha256")
chmod 600 "$ENCRYPTED" "$ENCRYPTED.sha256"
rm -f "$PLAIN"
if [[ "${#RUNNING_SERVICES[@]}" -gt 0 ]]; then
  docker compose -f "$COMPOSE_FILE" start "${RUNNING_SERVICES[@]}"
fi
STOP_ATTEMPTED=0
trap - EXIT

echo "Encrypted state backup created: $ENCRYPTED"
echo "Checksum: $ENCRYPTED.sha256"
