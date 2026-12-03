#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if [[ "${IZAKHONO_NAV_EDGE_CONFIRM:-}" != "ENABLE" ]]; then
  echo "Refusing public edge activation. Set IZAKHONO_NAV_EDGE_CONFIRM=ENABLE only after approving DNS, ports 80/443 and TLS exposure." >&2
  exit 30
fi
: "${NAV_DOMAIN:?Set NAV_DOMAIN to the approved public NAV hostname}"
if [[ "$NAV_DOMAIN" == *"://"* || "$NAV_DOMAIN" == */* || "$NAV_DOMAIN" == *" "* ]]; then
  echo "NAV_DOMAIN must be a hostname only, without scheme, path or spaces." >&2
  exit 31
fi

ENGINE_URL="http://127.0.0.1:${NAV_ENGINE_PORT:-8788}"
WEB_URL="http://127.0.0.1:${NAV_WEB_PORT:-8787}"
curl -fsS --max-time 8 "$ENGINE_URL/api/health" >/dev/null || {
  echo "Private NAV engine is not healthy; refusing public edge activation." >&2
  exit 32
}
curl -fsS --max-time 8 "$WEB_URL/" | grep -q 'IZAKHONO NAV' || {
  echo "Private NAV web gateway is not ready; refusing public edge activation." >&2
  exit 33
}
docker compose -f infra/contabo/nav-compose.yml config --quiet
echo "[NAV] enabling Caddy HTTPS edge for $NAV_DOMAIN"
NAV_DOMAIN="$NAV_DOMAIN" docker compose -f infra/contabo/nav-compose.yml up -d
echo '[NAV] edge container started; this is not proof of public readiness.'
echo "After confirming DNS points to this runtime, run: NAV_PUBLIC_URL=https://$NAV_DOMAIN ./infra/contabo/verify-nav.sh"
