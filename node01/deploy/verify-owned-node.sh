#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$EUID" -eq 0 ]]; then
  echo "Run as the non-root runtime account." >&2
  exit 2
fi
command -v podman >/dev/null 2>&1 || exit 2
systemctl --user is-active --quiet izakhono-node01.service || {
  echo "NODE01 service is not active." >&2
  systemctl --user status izakhono-node01.service --no-pager || true
  exit 1
}
podman container exists izakhono-node01 || { echo "NODE01 container is not present." >&2; exit 1; }
podman exec izakhono-node01 node -e "fetch('http://127.0.0.1:8940/health').then(async r=>{if(!r.ok)process.exit(1);const j=await r.json();console.log(JSON.stringify(j));}).catch(()=>process.exit(1))"

PORTS="$(podman inspect --format '{{json .HostConfig.PortBindings}}' izakhono-node01)"
if [[ "$PORTS" != "null" && "$PORTS" != "{}" ]]; then
  echo "Unexpected published host port bindings: $PORTS" >&2
  exit 1
fi

echo "NODE01_LOCAL_RUNTIME=HEALTHY"
echo "NODE01_HOST_PORTS=PUBLISHED_NONE"
echo "NODE01_REMOTE_EXECUTION=VERIFY_FRESH_OWNER_HEARTBEAT_SEPARATELY"
