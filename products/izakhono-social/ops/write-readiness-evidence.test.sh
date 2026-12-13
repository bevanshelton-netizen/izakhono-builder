#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WRITER="$ROOT/ops/write-readiness-evidence.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/backup"
printf '{"ok":true,"engine":"ok"}\n' > "$TMP/health.json"
printf '{"ok":true,"destructive":false,"database_tables":24,"media_files":0}\n' > "$TMP/restore.json"
printf '{"schema":"connecta.backup.v1","source_commit":"0123456789abcdef0123456789abcdef01234567"}\n' > "$TMP/backup/manifest.json"
printf 'checksum fixture\n' > "$TMP/backup/SHA256SUMS"

python3 - "$TMP/persistence.json" <<'PY'
import json,sys
keys = (
 'ok','health','httpOnlySessionProxy','profileEdit','communities','followingFeed',
 'postPersisted','threadedReply','reactionToggle','repostToggle','bookmarkToggle',
 'search','realHashtagTrends','discoverySurface','directMessages',
 'socialNotifications','logoutClearsCookie'
)
data={key:True for key in keys}
data.update(tokenLeak=False,behaviouralTrendRanking=False,behaviouralSuggestionRanking=False)
with open(sys.argv[1],'w',encoding='utf-8') as f: json.dump(data,f)
PY

export CONNECTA_EVIDENCE_ROOT="$TMP/evidence"
export CONNECTA_EVIDENCE_COMMIT=0123456789abcdef0123456789abcdef01234567
export CONNECTA_RUNTIME_ID=NODE01
export CONNECTA_RUNTIME_PROVIDER=test-runtime
bash "$WRITER" "$TMP/health.json" "$TMP/restore.json" "$TMP/backup" "$TMP/persistence.json" >/dev/null
python3 - "$CONNECTA_EVIDENCE_ROOT/persistence.ok" <<'PY'
import json,sys
data=json.load(open(sys.argv[1],encoding='utf-8'))
assert data['status']=='PASS'
assert data['proof']['postPersisted'] is True
assert data['proof']['tokenLeak'] is False
PY

rm -f "$CONNECTA_EVIDENCE_ROOT/persistence.ok"
python3 - "$TMP/persistence.json" <<'PY'
import json,sys
p=sys.argv[1]
d=json.load(open(p,encoding='utf-8')); d['postPersisted']=False
json.dump(d,open(p,'w',encoding='utf-8'))
PY
if bash "$WRITER" "$TMP/health.json" "$TMP/restore.json" "$TMP/backup" "$TMP/persistence.json" >/dev/null 2>&1; then
  echo "[FAIL] incomplete persistence smoke was accepted" >&2
  exit 1
fi
[[ ! -e "$CONNECTA_EVIDENCE_ROOT/persistence.ok" ]] || { echo "[FAIL] invalid persistence evidence was written" >&2; exit 1; }
echo "[PASS] CONNECTA persistence evidence requires complete, privacy-safe smoke proof"
