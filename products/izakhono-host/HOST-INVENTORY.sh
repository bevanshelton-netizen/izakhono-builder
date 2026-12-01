#!/usr/bin/env bash
set -Eeuo pipefail

# Read-only execution-host inventory for IZAKHONO HOST.
# This script does not install packages, change firewall/DNS, start containers,
# write files, contact external services, or attest ownership of the machine.

if [[ "$(uname -s 2>/dev/null || true)" != "Linux" ]]; then
  echo "HOST INVENTORY: Linux is required; no changes were made." >&2
  exit 2
fi

section() { printf '\n%s\n' "$1"; }
value() { printf '%-30s %s\n' "$1" "$2"; }
have() { command -v "$1" >/dev/null 2>&1; }

section "IZAKHONO HOST — READ-ONLY EXECUTION-HOST INVENTORY"
value "Captured (UTC):" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
value "Hostname:" "$(hostname 2>/dev/null || echo unavailable)"
value "Kernel:" "$(uname -srmo 2>/dev/null || echo unavailable)"
value "Architecture:" "$(uname -m 2>/dev/null || echo unavailable)"

if [[ -r /etc/os-release ]]; then
  os_name="$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release | head -n 1 | tr -d '"')"
  value "Operating system:" "${os_name:-unidentified Linux}"
else
  value "Operating system:" "Linux (release metadata unavailable)"
fi

section "COMPUTE AND STORAGE"
if have getconf; then
  value "Logical CPU count:" "$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo unavailable)"
elif have nproc; then
  value "Logical CPU count:" "$(nproc 2>/dev/null || echo unavailable)"
else
  value "Logical CPU count:" "measurement utility unavailable"
fi

if [[ -r /proc/meminfo ]]; then
  mem_mb="$(awk '/^MemTotal:/ {printf "%.0f MiB", $2/1024}' /proc/meminfo)"
  value "Installed memory:" "${mem_mb:-unavailable}"
else
  value "Installed memory:" "measurement unavailable"
fi

if have df; then
  printf '\nDisk capacity (filesystem, size, used, available, use%%):\n'
  df -hP / /opt /var/lib 2>/dev/null | awk '!seen[$1 FS $6]++'
else
  value "Disk capacity:" "df utility unavailable"
fi

section "NETWORK INTERFACES (LOCAL OBSERVATION ONLY)"
if have ip; then
  value "IPv4 default route:" "$(ip -4 route show default 2>/dev/null | head -n 1 || true)"
  printf 'Global IPv4 addresses:\n'
  ip -o -4 addr show scope global 2>/dev/null | awk '{print "  " $2 " " $4}' || true
  printf 'Global IPv6 addresses:\n'
  ip -o -6 addr show scope global 2>/dev/null | awk '{print "  " $2 " " $4}' || true
else
  value "Network inventory:" "ip utility unavailable"
fi

if have ss; then
  printf '\nListening TCP/UDP sockets (local address and port):\n'
  ss -H -lntup 2>/dev/null | awk '{print "  " $1 " " $5}' | sort -u
else
  value "Listening sockets:" "ss utility unavailable"
fi

section "CONTAINER RUNTIME"
if have docker; then
  docker_client_version="$(docker --version 2>/dev/null || true)"
  value "Docker client:" "${docker_client_version:-installed; version unavailable}"
  if docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    value "Docker daemon:" "reachable"
    value "Docker server version:" "$(docker info --format '{{.ServerVersion}}' 2>/dev/null)"
    value "Running containers:" "$(docker ps -q 2>/dev/null | wc -l | tr -d ' ')"
  else
    value "Docker daemon:" "not reachable with current permissions"
  fi
  if docker compose version >/dev/null 2>&1; then
    value "Docker Compose:" "$(docker compose version --short 2>/dev/null || docker compose version 2>/dev/null | head -n 1)"
  else
    value "Docker Compose:" "unavailable"
  fi
else
  value "Docker:" "not installed"
  value "Docker daemon:" "not available"
  value "Docker Compose:" "not available"
fi

section "IZAKHONO HOST ACTIVATION BOUNDARIES"
value "Physical/virtual resource ownership:" "NOT ATTESTED by this script"
value "IZAKHONO administrative authority:" "REQUIRES separate owner verification"
value "Public reachability and DNS:" "NOT tested"
value "Firewall policy and isolation:" "NOT certified"
value "Backup and restore:" "NOT tested"
value "Production activation:" "NOT authorised by this report"

printf '\nINVENTORY COMPLETE — READ-ONLY OBSERVATIONS ONLY\n'
printf 'This report is not a host certification, capacity approval, deployment, or production-live attestation.\n'
printf 'Review and redact operational metadata before sharing or storing the output.\n'
