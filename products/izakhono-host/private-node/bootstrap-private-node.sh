#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker Engine is required. Install Docker Desktop/Engine yourself, then rerun." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 is required." >&2
  exit 1
fi
if ! command -v openssl >/dev/null 2>&1; then
  echo "OpenSSL is required to generate local secrets." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  umask 077
  cat > .env <<EOF
HOST_RUNTIME_TOKEN=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 32)
MINIO_ROOT_USER=izakhono$(openssl rand -hex 4)
MINIO_ROOT_PASSWORD=$(openssl rand -hex 32)
EOF
  chmod 600 .env
  echo "Created local .env with random credentials (mode 600). Keep it private."
else
  echo "Using existing .env; credentials were not changed."
fi

docker compose --env-file .env -f compose.private.yml config --quiet
docker compose --env-file .env -f compose.private.yml up -d --build
echo
echo "Private node started. Local-only endpoints:"
echo "  HOST runtime health: http://127.0.0.1:18080/health"
echo "  PostgreSQL:          127.0.0.1:15432"
echo "  MinIO console:       http://127.0.0.1:19001"
echo "  Valkey:              127.0.0.1:16379"
echo "This stack uses an internal Docker network and loopback port bindings."
echo "It is not public hosting and has not been exposed to the Internet."
