# IZAKHONO OS — Desktop Alpha

**Status:** current-mainline source and image recipe. No ISO build or boot verification is claimed yet.

IZAKHONO OS is an owner-controlled operating-system product, not a desktop theme. The first target is a 64-bit PC desktop using a supported Linux kernel and hardware drivers while IZAKHONO owns the integrated product experience, system policy, application model, privacy controls, update/recovery process and developer interfaces.

## First alpha scope

- Debian 13 (trixie) live image, amd64.
- KDE Plasma desktop foundation with IZAKHONO-owned product shell to follow.
- NetworkManager, PipeWire, browser, office, media and application-discovery tools.
- Local-first operation; no IZAKHONO account required for basic use.
- No behavioural telemetry, advertising identifiers, profiling or silent diagnostics from IZAKHONO components.
- Security updates remain enabled in the build configuration.

## Build prerequisites

Use a disposable Debian 13 amd64 build environment with `live-build`, `debootstrap`, `squashfs-tools`, `xorriso` and sufficient free disk space. Run the build only in a disposable VM or authorized build host.

```bash
cd products/izakhono-os
sudo ./build.sh
```

Expected output: `live-image-amd64.hybrid.iso` and its SHA-256 checksum.

## Current limitations

- This is a live-image engineering alpha, not an installer-certified release.
- No ISO has yet been built or booted by this mainline implementation.
- Disk installation, dual boot, encryption, secure update/rollback and physical hardware support are not yet release-ready.
- The inherited alpha on PR #132 is being selectively reviewed; its stale branch is not merged into current main.

See [CORE-OS-ARCHITECTURE.md](CORE-OS-ARCHITECTURE.md) for the product-family architecture and release gates.
