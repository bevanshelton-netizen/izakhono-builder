#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "${ROOT}/verify-privacy.sh"
bash -n "${ROOT}/build.sh" "${ROOT}/verify-privacy.sh"
python3 - <<'PY'
from pathlib import Path
root = Path("products/izakhono-os")
packages = (root / "config/package-lists/izakhono-os.list.chroot").read_text().splitlines()
required = {"task-kde-desktop", "network-manager", "firefox-esr", "cryptsetup"}
missing = sorted(required.difference(packages))
if missing:
    raise SystemExit(f"Missing required desktop packages: {missing}")
if any(not line.strip() or line.lstrip().startswith("#") for line in packages):
    packages = [line.strip() for line in packages if line.strip() and not line.lstrip().startswith("#")]
if len(packages) != len(set(packages)):
    raise SystemExit("Duplicate package entries detected")
print("PACKAGE MANIFEST: PASSED")
PY
echo "IZAKHONO OS SOURCE CHECKS: PASSED"
