#!/usr/bin/env bash
# Read-only NODE01 host preflight. This script never installs packages, changes
# firewall rules, creates users, writes secrets, or provisions infrastructure.
set -uo pipefail

failures=0
info() { printf '[INFO] %s\n' "$*"; }
pass() { printf '[PASS] %s\n' "$*"; }
warn() { printf '[MANUAL] %s\n' "$*"; }
fail() { printf '[FAIL] %s\n' "$*"; failures=$((failures + 1)); }

if [[ -r /etc/os-release ]]; then
  . /etc/os-release
  info "Operating system: ${PRETTY_NAME:-unknown}"
  if [[ "${ID:-}" == ubuntu && "${VERSION_ID:-}" == "24.04" ]]; then
    pass "Ubuntu 24.04 detected"
  else
    fail "Expected Ubuntu Server 24.04 LTS; verify compatibility before enrollment"
  fi
else
  fail "Cannot read /etc/os-release"
fi

arch="$(uname -m 2>/dev/null || printf unknown)"
info "Architecture: $arch"
case "$arch" in
  x86_64|aarch64) pass "Supported 64-bit CPU architecture detected" ;;
  *) fail "Unsupported or unverified CPU architecture: $arch" ;;
esac

kernel="$(uname -r 2>/dev/null || printf unknown)"
info "Kernel: $kernel"

if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
  pass "systemd is active"
else
  fail "systemd is not active or systemctl is unavailable"
fi

if command -v node >/dev/null 2>&1; then
  node_version="$(node --version 2>/dev/null || true)"
  info "Node.js: ${node_version:-version unavailable}"
  if [[ "$node_version" =~ ^v(20|22|24)\. ]]; then
    pass "Node.js supported major version detected"
  else
    warn "Confirm Node.js LTS compatibility with the repository package requirements"
  fi
else
  warn "Node.js is not installed; this preflight does not install it"
fi

if command -v docker >/dev/null 2>&1; then
  info "Docker CLI: $(docker --version 2>/dev/null || printf unavailable)"
  if [[ "${OCI_RUNTIME_ENABLED:-false}" == "true" ]]; then
    if docker info >/dev/null 2>&1; then
      pass "Docker daemon is reachable for the current operator"
    else
      fail "OCI_RUNTIME_ENABLED=true but Docker daemon is not reachable"
    fi
  else
    info "OCI execution is not requested; Docker daemon access was not tested"
  fi
else
  if [[ "${OCI_RUNTIME_ENABLED:-false}" == "true" ]]; then
    fail "OCI_RUNTIME_ENABLED=true but Docker CLI is missing"
  else
    info "Docker CLI is absent; registry-only mode does not require it"
  fi
fi

if command -v df >/dev/null 2>&1; then
  info "Filesystem capacity (inspect the intended data mount before acceptance):"
  df -hP /var/lib 2>/dev/null || df -hP /
fi

if command -v free >/dev/null 2>&1; then
  info "Memory visible to this process:"
  free -h
fi

info "Preflight is informational; it does not verify account ownership, firewall policy, secrets, backups, restore, monitoring, DNS/TLS, or workload execution."
warn "Complete OWNED-RUNTIME-READINESS.md host acceptance evidence before enrolling NODE01."
if (( failures > 0 )); then
  printf '[RESULT] BLOCKED: %s blocking check(s) failed. No host changes were made.\n' "$failures"
  exit 1
fi
printf '[RESULT] PREFLIGHT PASSED: manual ownership and production-readiness gates remain. No host changes were made.\n'
