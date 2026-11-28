#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if [[ "\${IZAKHONO_NAV_EDGE_CONFIRM:-}" != "ENABLE" ]]; then
  echo "Refusing public edge activation. Set IZAKHONO_NAV_EDGE_CONFIRM=ENABLE only after approving DNS, ports 80/443 and TLS exposure." >&2
  exit 30
fi
: "\${NAV_DOMAIN:?Set NAV_DOMAIN to the approved public NAV hostname}"
if [[ "$NAV_DOMAIN" == *"://"* || "$NAV_DOMAIN" == */* || "$NAV_DOMAIN" == *" "* ]]; then
  echo "NAV_DOMAIN must be a hostname only, without scheme, path or spaces." >&2
  exit 31
fi

docker compose -f infra/contabo/nav-compose.yml config --quiet
echo "[NAV] enabling Caddy HTTPS edge for $NAV_DOMAIN"
NAV_DOMAIN="$NAV_DOMAIN" docker compose -f infra/contabo/nav-compose.yml up -d
echo '[NAV] edge container started; this is not proof of public readiness.'
echo "After confirming DNS points to this runtime, run: NAV_PUBLIC_URL=https://$NAV_DOMAIN ./infra/contabo/verify-nav.sh"
