"""Owner-runtime attachment boundary for IZAKHONO SENTINEL.

The owner runtime supplies an already-authorized database connection and a
persistent state directory. This module does not connect to or provision
external infrastructure.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import sentinel
from agent_security import AgentCredentialStore
from data_store import PostgresSentinelStore


def validate_state_directory(path: str | Path, *, production: bool = True) -> Path:
    raw = Path(path).expanduser()
    if not raw.is_absolute():
        raise ValueError("sentinel_state_path_must_be_absolute")
    if raw.is_symlink():
        raise ValueError("sentinel_state_path_must_not_be_symlink")
    resolved = raw.resolve(strict=False)
    if production and any(part in {"tmp", "var_tmp"} for part in resolved.parts):
        raise ValueError("temporary_state_path_forbidden_in_production")
    resolved.mkdir(parents=True, exist_ok=True, mode=0o700)
    if resolved.is_symlink() or not resolved.is_dir():
        raise ValueError("sentinel_state_directory_invalid")
    os.chmod(resolved, 0o700)
    return resolved


def initialize_owned_runtime(
    *,
    database_connection: Any,
    tenant_id: str,
    state_directory: str | Path,
    production: bool = True,
) -> dict:
    """Attach owner-authorized durable services before starting the HTTP server."""
    state_path = validate_state_directory(state_directory, production=production)
    store = PostgresSentinelStore(database_connection, tenant_id=tenant_id)
    sentinel.STATE_PATH = state_path
    sentinel.EVENTS = state_path / "events.jsonl"
    sentinel.LATEST = state_path / "latest.json"
    sentinel.AGENT_CREDENTIALS = AgentCredentialStore(state_path / "security")
    sentinel.attach_data_store(store)
    return {
        "data_store_attached": True,
        "tenant_id": tenant_id,
        "state_directory": str(state_path),
        "credential_store": "owner_state_directory",
        "production": production,
    }
