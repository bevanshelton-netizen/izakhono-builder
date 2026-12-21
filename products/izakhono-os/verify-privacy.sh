#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGES="${ROOT}/config/package-lists/izakhono-os.list.chroot"
BUILD="${ROOT}/build.sh"

test -s "${PACKAGES}"
test -s "${BUILD}"
grep -q -- '--security true' "${BUILD}"
grep -q -- '--updates true' "${BUILD}"
if grep -Eq -- '--security false|--updates false' "${BUILD}"; then
  echo "Security/update repositories must not be disabled." >&2
  exit 1
fi

# Reject obvious telemetry packages in the first-party package manifest.
if grep -Eiq '(^|[[:space:]])(popularity-contest|ubuntu-report|whoopsie|apport)([[:space:]]|$)' "${PACKAGES}"; then
  echo "Telemetry/automatic-reporting package found in OS package manifest." >&2
  exit 1
fi

test -s "${ROOT}/PRIVACY.md"
echo "PRIVACY SOURCE GATE: PASSED (human and image-level review still required)"
