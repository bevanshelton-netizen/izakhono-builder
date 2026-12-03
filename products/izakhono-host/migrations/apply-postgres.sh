#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.owned.yml}"
for migration in migrations/0001_host.sql migrations/0002_customer_001.sql migrations/0003_dns_authority.sql migrations/0004_files.sql; do
  echo "[IZAKHONO] Applying $migration"
  docker compose -f "$COMPOSE_FILE" exec -T postgres psql \
    -U "${POSTGRES_USER:-izakhono}" \
    -d "${POSTGRES_DB:-izakhono}" \
    -v ON_ERROR_STOP=1 < "$migration"
done
echo "[PASS] HOST and FILES PostgreSQL migrations applied."
