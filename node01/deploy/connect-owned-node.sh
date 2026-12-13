#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "\${EUID}" -eq 0 ]]; then echo "Run as the same non-root runtime account used for installation." >&2; exit 2; fi
CONFIG_DIR="\${XDG_CONFIG_HOME:-$HOME/.config}/izakhono/node01"
ENV_FILE="$CONFIG_DIR/node01.env"
[[ -f "$ENV_FILE" ]] || { echo "NODE01 is not installed for this account." >&2; exit 2; }
command -v systemctl >/dev/null 2>&1 || exit 2
read -r -p "Registered NODE01 node ID: " NODE_ID
[[ "$NODE_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$ ]] || { echo "Invalid node ID format." >&2; exit 2; }
read -r -s -p "One-time-issued NODE01 agent token: " AGENT_TOKEN
printf '\n'
[[ "\${#AGENT_TOKEN}" -ge 32 && "$AGENT_TOKEN" != *[[:space:]]* ]] || { unset AGENT_TOKEN; echo "Agent token must be at least 32 characters and contain no whitespace." >&2; exit 2; }
tmp="$(mktemp "$CONFIG_DIR/node01.env.XXXXXX")"
trap 'rm -f "$tmp"; unset AGENT_TOKEN' EXIT
awk -v id="$NODE_ID" -v token="$AGENT_TOKEN" '
  BEGIN { seen_id=0; seen_token=0 }
  /^NODE01_NODE_ID=/ { print "NODE01_NODE_ID=" id; seen_id=1; next }
  /^NODE01_AGENT_TOKEN=/ { print "NODE01_AGENT_TOKEN=" token; seen_token=1; next }
  { print }
  END { if (!seen_id) print "NODE01_NODE_ID=" id; if (!seen_token) print "NODE01_AGENT_TOKEN=" token }
' "$ENV_FILE" > "$tmp"
chmod 600 "$tmp"
mv "$tmp" "$ENV_FILE"
unset AGENT_TOKEN
trap - EXIT
systemctl --user restart izakhono-node01.service
echo "Credentials saved with mode 600 and NODE01 service restarted."
echo "Confirm a fresh heartbeat in the IZAKHONO ONE Owner Command Centre."
