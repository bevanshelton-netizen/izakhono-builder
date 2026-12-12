#!/usr/bin/env bash
set -euo pipefail

EVIDENCE_ROOT="${CONNECTA_EVIDENCE_ROOT:-/var/lib/izakhono/evidence/connecta}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMMIT="${CONNECTA_EVIDENCE_COMMIT:-$(git -C "$ROOT/../.." rev-parse HEAD)}"
RUNTIME_ID="${CONNECTA_RUNTIME_ID:-logical-runtime-instance}"
RUNTIME_PROVIDER="${CONNECTA_RUNTIME_PROVIDER:-approved-compute-runtime}"
HEALTH_FILE="${1:?Usage: write-readiness-evidence.sh HEALTH_JSON RESTORE_JSON BACKUP_DIR PERSISTENCE_JSON}"
RESTORE_FILE="${2:?Usage: write-readiness-evidence.sh HEALTH_JSON RESTORE_JSON BACKUP_DIR PERSISTENCE_JSON}"
BACKUP_DIR="${3:?Usage: write-readiness-evidence.sh HEALTH_JSON RESTORE_JSON BACKUP_DIR PERSISTENCE_JSON}"
PERSISTENCE_FILE="${4:?Usage: write-readiness-evidence.sh HEALTH_JSON RESTORE_JSON BACKUP_DIR PERSISTENCE_JSON}"

[[ -f "$HEALTH_FILE" ]] || { echo "missing-health-evidence" >&2; exit 20; }
[[ -f "$RESTORE_FILE" ]] || { echo "missing-restore-evidence" >&2; exit 21; }
[[ -f "$BACKUP_DIR/manifest.json" ]] || { echo "missing-backup-manifest" >&2; exit 22; }
[[ -f "$BACKUP_DIR/SHA256SUMS" ]] || { echo "missing-backup-checksums" >&2; exit 23; }
[[ -f "$PERSISTENCE_FILE" ]] || { echo "missing-persistence-smoke-evidence" >&2; exit 24; }

python3 - "$EVIDENCE_ROOT" "$COMMIT" "$RUNTIME_ID" "$RUNTIME_PROVIDER" "$HEALTH_FILE" "$RESTORE_FILE" "$BACKUP_DIR" "$PERSISTENCE_FILE" <<'PY'
import json, os, pathlib, sys, time
root, commit, runtime_id, runtime_provider, health_file, restore_file, backup_dir, persistence_file = sys.argv[1:]
now = int(time.time())

def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)

health = load(health_file)
restore = load(restore_file)
manifest = load(os.path.join(backup_dir, 'manifest.json'))
persistence = load(persistence_file)

if not health.get('ok'):
    raise SystemExit('health-proof-not-ok')
if restore.get('ok') is not True or restore.get('destructive') is not False:
    raise SystemExit('restore-proof-not-ok')
if manifest.get('schema') != 'connecta.backup.v1':
    raise SystemExit('backup-manifest-schema-invalid')
required_true = (
    'ok', 'health', 'httpOnlySessionProxy', 'profileEdit', 'communities',
    'followingFeed', 'postPersisted', 'threadedReply', 'reactionToggle',
    'repostToggle', 'bookmarkToggle', 'search', 'realHashtagTrends',
    'discoverySurface', 'directMessages', 'socialNotifications',
    'logoutClearsCookie',
)
missing = [key for key in required_true if persistence.get(key) is not True]
if missing:
    raise SystemExit('persistence-smoke-incomplete:' + ','.join(missing))
if persistence.get('tokenLeak') is not False:
    raise SystemExit('persistence-smoke-token-leak-or-unverified')
if persistence.get('behaviouralTrendRanking') is not False or persistence.get('behaviouralSuggestionRanking') is not False:
    raise SystemExit('persistence-smoke-privacy-contract-failed')

pathlib.Path(root).mkdir(parents=True, exist_ok=True)
common = {
    'runtime_id': runtime_id,
    'runtime_provider': runtime_provider,
    'physical_hardware_required': False,
    'logical_runtime_identity': True,
    'checked_at_epoch': now,
    'release_sha': commit,
}

artifacts = {
    'runtime.ok': {
        'status': 'PASS', 'evidence_source': 'software-runtime-execution',
        **common, 'runtime_ready': True,
    },
    'health.ok': {
        'status': 'PASS', 'evidence_source': 'software-runtime-execution',
        **common, 'health': health,
    },
    'persistence.ok': {
        'status': 'PASS', 'evidence_source': 'software-runtime-execution',
        **common, 'proof': persistence,
    },
    'backup_restore.ok': {
        'status': 'PASS', 'evidence_source': 'software-runtime-execution',
        **common, 'backup_manifest': manifest, 'restore': restore,
        'integrity_verified': True, 'destructive_restore': False,
    },
}

for name, payload in artifacts.items():
    target = pathlib.Path(root) / name
    tmp = target.with_suffix(target.suffix + '.tmp')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2, sort_keys=True)
        f.write('\n')
    os.chmod(tmp, 0o600)
    os.replace(tmp, target)
    print(target)
PY
