#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${ROOT_DIR}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run inside a disposable Debian 13 build environment with sudo: sudo ./build.sh" >&2
  exit 1
fi

for tool in lb debootstrap mksquashfs xorriso sha256sum; do
  command -v "${tool}" >/dev/null 2>&1 || {
    echo "Missing build prerequisite: ${tool}" >&2
    exit 2
  }
done

echo "== IZAKHONO OS Desktop Alpha =="
bash ./verify-privacy.sh

# Security and updates repositories are deliberately enabled.
lb clean --purge || true
lb config \
  --mode debian \
  --distribution trixie \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --debian-installer live \
  --archive-areas "main contrib non-free-firmware" \
  --security true \
  --updates true \
  --apt-recommends true \
  --bootappend-live "boot=live components username=izakhono hostname=izakhono-os"

lb build

ISO="live-image-amd64.hybrid.iso"
test -s "${ISO}" || { echo "Expected ISO not produced: ${ISO}" >&2; exit 3; }
sha256sum "${ISO}" | tee "${ISO}.sha256"
printf 'IMAGE BUILT (not yet VM- or hardware-verified): %s\n' "${ISO}"
