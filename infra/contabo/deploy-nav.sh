#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

# Runs on a separately approved execution host. NODE01 is a logical software
# identity, never a physical host/runtime name.
if [[ "\${IZAKHONO_NAV_DEPLOY_CONFIRM:-}" != "DEPLOY" ]]; then
  echo "Refusing NAV deployment. Set IZAKHONO_NAV_DEPLOY_CONFIRM=DEPLOY after approving the target runtime." >&2
  exit 20
fi

export NAV_RUNTIME_ID="\${NAV_RUNTIME_ID:-NAV-OWNED-01}"
export NAV_RELEASE_ID="\${NAV_RELEASE_ID:-IZAKHONO-NAV-$(git rev-parse --short HEAD)}"
export NAV_ENGINE_PORT="\${NAV_ENGINE_PORT:-8788}"
export NAV_WEB_PORT="\${NAV_WEB_PORT:-8787}"
WAIT_MINUTES="\${NAV_DEPLOY_WAIT_MINUTES:-120}"

[[ "$NAV_RUNTIME_ID" != "NODE01" ]] || {
  echo "NAV_RUNTIME_ID must identify the execution runtime, not logical NODE01." >&2
  exit 21
}

printf '[NAV][%s] release=%s\n' "$NAV_RUNTIME_ID" "$NAV_RELEASE_ID"
./infra/contabo/preflight-nav.sh
./products/izakhono-nav/stack/scripts/activate.sh

echo "[NAV] waiting up to $WAIT_MINUTES minutes for owned dependencies..."
ready=0
for attempt in $(seq 1 "$((WAIT_MINUTES * 2))"); do
  if health="$(curl -fsS --max-time 8 "http://127.0.0.1:\${NAV_ENGINE_PORT}/api/health" 2>/dev/null)"; then
    if printf '%s' "$health" | node -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
        try {
          const h=JSON.parse(s);
          process.exit(h.ready===true&&h.routing==="ready"&&h.search==="ready"&&h.tiles==="ready"&&h.node01Required===false?0:1);
        } catch { process.exit(1); }
      });
    '; then
      ready=1
      echo '[NAV] routing, search and map tiles are ready.'
      break
    fi
  fi
  printf '[NAV] dependencies initializing (%s/%s).\n' "$attempt" "$((WAIT_MINUTES * 2))"
  sleep 30
done
if [[ "$ready" -ne 1 ]]; then
  echo '[NAV] dependencies did not become ready within the deployment window.' >&2
  docker compose --env-file products/izakhono-nav/stack/.env -f products/izakhono-nav/stack/compose.yaml logs --tail=100 || true
  exit 22
fi

NAV_ENGINE_VERIFY_URL="http://127.0.0.1:\${NAV_ENGINE_PORT}" \
NAV_WEB_VERIFY_URL="http://127.0.0.1:\${NAV_WEB_PORT}" \
  ./products/izakhono-nav/stack/scripts/verify.sh

echo "[NAV] PRIVATE OWNED STACK VERIFIED on runtime $NAV_RUNTIME_ID."
echo '[NAV] Public HTTPS edge has NOT been enabled. Use enable-nav-edge.sh only after DNS/TLS approval.'
