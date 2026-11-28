#!/usr/bin/env bash
set -euo pipefail

fail(){ echo "[BLOCKED] $*" >&2; exit 1; }
pass(){ echo "[PASS] $*"; }

[[ "$(id -u)" -ne 0 ]] || fail "Run this preflight as the dedicated unprivileged build-executor account, never root."
pass "Executor process is not running as root."

for tool in buildkitd buildctl rootlesskit slirp4netns newuidmap newgidmap unshare awk grep; do
  command -v "$tool" >/dev/null 2>&1 || fail "Required rootless BuildKit dependency is missing: $tool"
done
pass "Rootless BuildKit, RootlessKit, slirp4netns and user-namespace helper binaries are installed."
BUILD_VERSION=$(buildkitd --version | grep -oE 'v[0-9]+\\.[0-9]+\\.[0-9]+' | head -n1 | tr -d 'v')
[[ -n "$BUILD_VERSION" ]] || fail "Could not determine the BuildKit daemon version."
[[ "$(printf '%s\\n' 0.34.2 "$BUILD_VERSION" | sort -V | head -n1)" == "0.34.2" ]] || fail "BuildKit v0.34.2 or newer is required for enforced proxy networking."
pass "BuildKit version $BUILD_VERSION supports mandatory proxy-network enforcement."

unshare -Ur true >/dev/null 2>&1 || fail "Unprivileged user namespaces are unavailable or blocked by host policy."
pass "Unprivileged user namespaces are available."

USER_NAME=$(id -un)
USER_ID=$(id -u)
for file in /etc/subuid /etc/subgid; do
  [[ -r "$file" ]] || fail "$file is missing or unreadable."
  awk -F: -v user="$USER_NAME" -v uid="$USER_ID" '($1==user || $1==uid) && $3>=65536 {found=1} END{exit !found}' "$file" || fail "$USER_NAME needs a subordinate ID range of at least 65,536 in $file."
done
pass "Dedicated executor has subordinate UID and GID ranges."

[[ -r /sys/fs/cgroup/cgroup.controllers ]] || fail "Unified cgroup v2 is required."
CONTROLLERS=$(cat /sys/fs/cgroup/cgroup.controllers)
for controller in cpu memory pids; do
  grep -qw "$controller" <<<"$CONTROLLERS" || fail "Required cgroup controller is unavailable: $controller"
done
pass "cgroup v2 exposes CPU, memory and process controllers."

if [[ -S /var/run/docker.sock ]] && { [[ -r /var/run/docker.sock ]] || [[ -w /var/run/docker.sock ]]; }; then
  fail "Docker socket is accessible to the executor identity; remove the mount and group permission."
fi
if [[ "${BUILDKIT_HOST:-}" == tcp://* ]]; then
  fail "TCP BuildKit endpoints are forbidden; use a private Unix socket."
fi
if [[ "${BUILDKITD_FLAGS:-}" == *"--oci-worker-no-process-sandbox"* ]]; then
  fail "The no-process-sandbox shortcut is forbidden."
fi
pass "No Docker socket, TCP BuildKit endpoint or forbidden process-sandbox flag detected."

[[ -n "${HTTPS_PROXY:-${https_proxy:-}}" ]] || fail "HTTPS_PROXY must point to the controlled egress-filtering proxy."
[[ -n "${HTTP_PROXY:-${http_proxy:-}}" ]] || fail "HTTP_PROXY must point to the controlled egress-filtering proxy."
[[ -z "${NO_PROXY:-}" && -z "${no_proxy:-}" ]] || fail "NO_PROXY/no_proxy must be empty; bypass lists are forbidden."
[[ -n "${IZKH_EGRESS_POLICY_ID:-}" ]] || fail "IZKH_EGRESS_POLICY_ID must identify the reviewed egress allowlist policy."
pass "Controlled HTTP(S) proxy and explicit egress policy identity are configured."

buildkitd --version
buildctl --version
pass "Binary versions recorded. This preflight does not prove daemon isolation or authorize customer builds."
