#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "\${EUID}" -eq 0 ]]; then echo "Run as the dedicated non-root runtime account, not root." >&2; exit 2; fi
for command in podman systemctl install; do
  command -v "$command" >/dev/null 2>&1 || { echo "Missing required command: $command" >&2; exit 2; }
done
systemctl --user show-environment >/dev/null 2>&1 || { echo "A running systemd user manager is required for rootless Quadlet." >&2; exit 2; }
SCRIPT_DIR="$(cd -- "$(dirname -- "\${BASH_SOURCE[0]}")" && pwd)"
NODE01_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
CONFIG_DIR="\${XDG_CONFIG_HOME:-$HOME/.config}/izakhono/node01"
QUADLET_DIR="\${XDG_CONFIG_HOME:-$HOME/.config}/containers/systemd"
ENV_FILE="$CONFIG_DIR/node01.env"
IMAGE="localhost/izakhono-node01:local"
umask 077
install -d -m 700 "$CONFIG_DIR" "$QUADLET_DIR"
if [[ ! -f "$ENV_FILE" ]]; then
  command -v openssl >/dev/null 2>&1 || { echo "OpenSSL is required to generate the local runtime secret." >&2; exit 2; }
  LOCAL_TOKEN="$(openssl rand -hex 32)"
  { printf 'NODE01_CONTROL_TOKEN=%s\n' "$LOCAL_TOKEN"; printf 'IZAKHONO_CONTROL_PLANE_URL=https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api\n'; } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  unset LOCAL_TOKEN
else
  chmod 600 "$ENV_FILE"
fi
echo "Building the NODE01-SW image with rootless Podman..."
podman build --pull=always --tag "$IMAGE" --file "$NODE01_DIR/Dockerfile" "$NODE01_DIR"
install -m 600 "$SCRIPT_DIR/izakhono-node01.container" "$QUADLET_DIR/izakhono-node01.container"
systemctl --user daemon-reload
systemctl --user enable --now izakhono-node01.service
echo "NODE01-SW service installed. No host port is published; outbound HTTPS only."
echo "Remote job execution remains disabled until the Owner Command Centre issues a node ID and dedicated agent token."
echo "Use deploy/connect-owned-node.sh after owner registration, then deploy/verify-owned-node.sh."
if command -v loginctl >/dev/null 2>&1; then
  LINGER="$(loginctl show-user "$USER" -p Linger --value 2>/dev/null || true)"
  if [[ "$LINGER" != "yes" ]]; then
    echo "For automatic startup after logout/reboot, an administrator should run: sudo loginctl enable-linger $USER"
  fi
fi
