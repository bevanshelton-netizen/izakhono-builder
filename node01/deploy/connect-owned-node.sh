#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$EUID" -eq 0 ]]; then
  echo "Run as the same non-root runtime account used for installation." >&2
  exit 2
fi
CONFIG_DIR="$HOME/.config/izakhono/node01"
ENV_FILE="$CONFIG_DIR/node01.env"
[[ -f "$ENV_FILE" ]] || { echo "NODE01 is not installed for this account." >&2; exit 2; }
command -v systemctl >/dev/null 2>&1 || exit 2

read -r -p "Registered NODE01 node ID: " NODE_ID
[[ "$NODE_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$ ]] || { echo "Invalid node ID format." >&2; exit 2; }
read -r -s -p "One-time-issued NODE01 agent token: " AGENT_TOKEN
printf '\n'
TOKEN_LENGTH="$(printf '%s' "$AGENT_TOKEN" | wc -c | tr -d ' ')"
[[ "$TOKEN_LENGTH" -ge 32 && "$AGENT_TOKEN" =~ ^[A-Za-z0-9_-]+$ ]] || {
  unset AGENT_TOKEN
  echo "Agent token must be at least 32 URL-safe characters." >&2
  exit 2
}

tmp="$(mktemp "$CONFIG_DIR/node01.env.XXXXXX")"
trap 'rm -f "$tmp"; unset AGENT_TOKEN' EXIT
{
  seen_id=0
  seen_token=0
  seen_endpoint=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    case "$line" in
      NODE01_NODE_ID=*) printf 'NODE01_NODE_ID=%s\n' "$NODE_ID"; seen_id=1 ;;
      NODE01_AGENT_TOKEN=*) printf 'NODE01_AGENT_TOKEN=%s\n' "$AGENT_TOKEN"; seen_token=1 ;;
      IZAKHONO_CONTROL_PLANE_URL=*) printf 'IZAKHONO_CONTROL_PLANE_URL=https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api\n'; seen_endpoint=1 ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < "$ENV_FILE"
  [[ "$seen_id" -eq 1 ]] || printf 'NODE01_NODE_ID=%s\n' "$NODE_ID"
  [[ "$seen_token" -eq 1 ]] || printf 'NODE01_AGENT_TOKEN=%s\n' "$AGENT_TOKEN"
  [[ "$seen_endpoint" -eq 1 ]] || printf 'IZAKHONO_CONTROL_PLANE_URL=https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api\n'
} > "$tmp"
chmod 600 "$tmp"
mv "$tmp" "$ENV_FILE"
unset AGENT_TOKEN
trap - EXIT

systemctl --user restart izakhono-node01.service
echo "Credentials saved with mode 600 and NODE01 service restarted."
echo "Confirm a fresh heartbeat in the IZAKHONO ONE Owner Command Centre."
