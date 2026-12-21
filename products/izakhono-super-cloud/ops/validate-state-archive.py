#!/usr/bin/env python3
"""Strict preflight validation for NODE01 state backup tar.gz archives."""
from __future__ import annotations

import sys
import tarfile


ALLOWED_ROOTS = {"node-agent", "scheduler-engine"}


def validate(path: str) -> None:
    seen: set[str] = set()
    roots: set[str] = set()

    with tarfile.open(path, mode="r:gz") as archive:
        for member in archive:
            raw_name = member.name
            if not raw_name or raw_name.startswith("/") or "\\" in raw_name:
                raise ValueError(f"unsafe archive path: {raw_name!r}")

            # A single trailing slash is normal for tar directory entries.
            name = raw_name[:-1] if raw_name.endswith("/") else raw_name
            parts = name.split("/")
            if any(part in {"", ".", ".."} for part in parts):
                raise ValueError(f"unsafe archive path component: {raw_name!r}")

            root = parts[0]
            if root not in ALLOWED_ROOTS:
                raise ValueError(f"unexpected archive root: {root!r}")
            if name in seen:
                raise ValueError(f"duplicate archive member: {name!r}")
            seen.add(name)

            if not (member.isdir() or member.isfile()):
                raise ValueError(f"links and special files are forbidden: {name!r}")

            if len(parts) == 1:
                if not member.isdir():
                    raise ValueError(f"state root must be a directory: {name!r}")
                roots.add(root)

    missing = ALLOWED_ROOTS - roots
    if missing:
        raise ValueError(f"required state roots missing: {', '.join(sorted(missing))}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: validate-state-archive.py ARCHIVE.tar.gz", file=sys.stderr)
        raise SystemExit(2)
    try:
        validate(sys.argv[1])
    except (OSError, tarfile.TarError, ValueError) as error:
        print(f"Invalid state archive: {error}", file=sys.stderr)
        raise SystemExit(1)
    print("State archive structure: PASS")
