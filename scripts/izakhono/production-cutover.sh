#!/usr/bin/env bash
set -euo pipefail

# NexTradeFinX owned-runtime cutover adapter.
# This script is deliberately fail-closed: it requires a separately approved
# execution-environment binding and deploy adapter. NODE01 remains a software
# identity; runtime_host identifies the separate execution environment.

fail(){ echo "[FAIL] $*" >&2; exit 10; }
pass(){ echo "[PASS] $*"; }

REVISION="${IZAKHONO_RELEASE_REVISION:-}"
PUBLIC_URL="${IZAKHONO_PUBLIC_URL:-}"
STATE_ROOT="${IZAKHONO_STATE_ROOT:-}"
CONTRACT="${IZAKHONO_RELEASE_CONTRACT:-}"
BINDING="${IZAKHONO_RUNTIME_BINDING_FILE:-}"
REGISTRY="${IZAKHONO_OCI_REGISTRY:-}"
DEPLOY_ADAPTER="${IZAKHONO_RUNTIME_DEPLOY_ADAPTER:-}"

[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]] || fail "release revision must be a full commit SHA"
[[ "$PUBLIC_URL" =~ ^https://[^/]+/?$ ]] || fail "public URL must be a verified HTTPS origin"
[[ -n "$STATE_ROOT" ]] || fail "state root is required"
[[ -f "$CONTRACT" ]] || fail "release contract is missing"
[[ -f "$BINDING" ]] || fail "approved runtime binding file is missing"
[[ -x "$DEPLOY_ADAPTER" ]] || fail "approved IZAKHONO runtime deploy adapter is unavailable"
[[ "$REGISTRY" =~ ^[A-Za-z0-9._:-]+(/[A-Za-z0-9._-]+)*$ ]] || fail "IZAKHONO OCI registry is missing or invalid"

for cmd in jq docker curl; do command -v "$cmd" >/dev/null 2>&1 || fail "$cmd is required"; done
docker buildx version >/dev/null 2>&1 || fail "Docker Buildx is required"

jq -e '
  .identity_type == "software-runtime" and
  .ownership == "izakhono-owned" and
  .production_claim == "NOT_YET_PUBLIC"
' "$CONTRACT" >/dev/null || fail "release contract identity, ownership or production claim is invalid"

jq -e '
  .schema == "izakhono.runtime-binding/v1" and
  .logical_node_id == "NODE01" and
  .identity_type == "software-runtime" and
  .ownership == "izakhono-owned" and
  .runtime_host_is_separate == true and
  (.runtime_host | type == "string" and length > 0) and
  (.approved == true)
' "$BINDING" >/dev/null || fail "runtime binding is not approved or does not preserve software/host separation"

RUNTIME_HOST="$(jq -r '.runtime_host' "$BINDING")"
IMAGE_TAG="$REGISTRY/nextradefinx:$REVISION"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
METADATA="$WORK/build-metadata.json"

pass "approved NODE01 software identity and separate execution binding verified"
pass "building immutable NexTradeFinX release from $REVISION"

docker buildx build \
  --file Dockerfile \
  --push \
  --tag "$IMAGE_TAG" \
  --metadata-file "$METADATA" \
  .

DIGEST="$(jq -r '."containerimage.digest" // empty' "$METADATA")"
[[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "registry did not return an immutable image digest"
IMAGE="$REGISTRY/nextradefinx@$DIGEST"

pass "immutable image published: $IMAGE"
"$DEPLOY_ADAPTER" deploy \
  --image "$IMAGE" \
  --logical-node NODE01 \
  --runtime-host "$RUNTIME_HOST" \
  --container-port 3000 \
  --network izakhono_private \
  --health-path /api/status \
  --release "$REVISION"

# A healthy public endpoint is only a deployment handoff signal. The release
# authority writes live=false; independent acceptance and promotion are separate.
HEALTHY=false
for attempt in {1..12}; do
  if curl --fail --silent --show-error --max-time 5 "$PUBLIC_URL/api/status" >/dev/null 2>&1; then
    HEALTHY=true
    break
  fi
  sleep 5
done
[ "$HEALTHY" = true ] || fail "public health check did not pass; release remains unaccepted"

mkdir -p "$STATE_ROOT/evidence/nextradefinx"
jq -n \
  --arg revision "$REVISION" \
  --arg image "$IMAGE" \
  --arg runtime_host "$RUNTIME_HOST" \
  --arg public_url "$PUBLIC_URL" \
  --arg timestamp "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{schema:"izakhono.nextradefinx.handoff/v1",application:"nextradefinx",revision:$revision,image:$image,logical_node_id:"NODE01",identity_type:"software-runtime",runtime_host:$runtime_host,runtime_host_is_separate:true,public_url:$public_url,health:"PASS",acceptance:"PENDING",promotion:"PENDING",live:false,observed_at:$timestamp}' \
  > "$STATE_ROOT/evidence/nextradefinx/$REVISION-handoff.json"
chmod 600 "$STATE_ROOT/evidence/nextradefinx/$REVISION-handoff.json"
pass "NexTradeFinX NODE01 deployment handoff completed; acceptance/promotion pending and LIVE=false"
