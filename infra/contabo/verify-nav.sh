#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

export NAV_ENGINE_VERIFY_URL="\${NAV_ENGINE_VERIFY_URL:-http://127.0.0.1:\${NAV_ENGINE_PORT:-8788}}"
export NAV_WEB_VERIFY_URL="\${NAV_WEB_VERIFY_URL:-http://127.0.0.1:\${NAV_WEB_PORT:-8787}}"

./products/izakhono-nav/stack/scripts/verify.sh
if [[ -n "\${NAV_PUBLIC_URL:-}" ]]; then
  node infra/contabo/production-verify-nav.js "$NAV_PUBLIC_URL"
else
  echo '[NAV] public HTTPS not tested; set NAV_PUBLIC_URL after approved edge/DNS activation.'
fi
