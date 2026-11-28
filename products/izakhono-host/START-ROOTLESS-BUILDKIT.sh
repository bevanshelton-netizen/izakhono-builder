#!/usr/bin/env bash
set -euo pipefail
umask 077

fail(){ echo "[BLOCKED] $*" >&2; exit 1; }
[[ "$(id -u)" -ne 0 ]] || fail "Rootless BuildKit must never run as root."
for tool in rootlesskit slirp4netns buildkitd; do command -v "$tool" >/dev/null 2>&1 || fail "Missing required executable: $tool"; done
BUILD_VERSION=$(buildkitd --version | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | head -n1 | tr -d 'v')
[[ -n "$BUILD_VERSION" ]] || fail "Could not determine the BuildKit daemon version."
[[ "$(printf '%s\n' 0.34.2 "$BUILD_VERSION" | sort -V | head -n1)" == "0.34.2" ]] || fail "BuildKit v0.34.2 or newer is required."

# All build-step HTTP(S) traffic must pass through an owner-operated filtering proxy.
# The proxy must enforce an explicit destination allowlist and deny by default.
[[ -n "${HTTPS_PROXY:-${https_proxy:-}}" ]] || fail "HTTPS_PROXY must point to the controlled egress-filtering proxy."
[[ -n "${HTTP_PROXY:-${http_proxy:-}}" ]] || fail "HTTP_PROXY must point to the controlled egress-filtering proxy."
[[ -z "${NO_PROXY:-}" && -z "${no_proxy:-}" ]] || fail "NO_PROXY/no_proxy must be empty; bypass lists are not permitted."
[[ -n "${IZKH_EGRESS_POLICY_ID:-}" ]] || fail "IZKH_EGRESS_POLICY_ID must identify the active, reviewed egress allowlist policy."

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
"$SCRIPT_DIR/ROOTLESS-BUILDKIT-PREFLIGHT.sh"
CONFIG="${IZKH_BUILDKIT_CONFIG:-$SCRIPT_DIR/buildkitd.rootless.toml}"
[[ -r "$CONFIG" ]] || fail "Rootless BuildKit configuration is missing."
grep -Eq '^proxyNetwork[[:space:]]*=[[:space:]]*true$' "$CONFIG" || fail "BuildKit proxy network enforcement must be enabled."
grep -Eq '^insecure-entitlements[[:space:]]*=[[:space:]]*\[\][[:space:]]*$' "$CONFIG" || fail "BuildKit insecure entitlements must remain empty."
grep -Eq '^[[:space:]]*noProcessSandbox[[:space:]]*=[[:space:]]*false$' "$CONFIG" || fail "BuildKit process sandbox must remain enabled."
grep -Eq '^[[:space:]]*rootless[[:space:]]*=[[:space:]]*true$' "$CONFIG" || fail "OCI worker must be rootless."
grep -Eq '^[[:space:]]*max-parallelism[[:space:]]*=[[:space:]]*1$' "$CONFIG" || fail "Build worker parallelism must remain capped at one."

RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
[[ -d "$RUNTIME_DIR" && -O "$RUNTIME_DIR" ]] || fail "XDG_RUNTIME_DIR must exist and be owned by the dedicated executor user."
SOCKET_DIR="$RUNTIME_DIR/izakhono-buildkit"
mkdir -m 700 -p "$SOCKET_DIR"
SOCKET="$SOCKET_DIR/buildkitd.sock"
[[ ! -S "$SOCKET" ]] || fail "BuildKit socket already exists; inspect the existing daemon before restart."
[[ ! -e "$SOCKET" ]] || fail "BuildKit socket path is occupied by a non-socket file."

# RootlessKit creates a separate network namespace and blocks access to host loopback.
# BuildKit proxyNetwork routes build-step HTTP(S) traffic through the upstream proxy.
# Registry/Git/HTTP source resolution still requires a per-request source policy.
exec rootlesskit --net=slirp4netns --copy-up=/etc --disable-host-loopback \
  buildkitd --config "$CONFIG" --addr "unix://$SOCKET"
