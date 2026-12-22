"""Validated adapters for existing IZAKHONO Guardian and FORTRESS contracts.

This module translates evidence; it does not execute routing changes, access
execution hosts, or claim that the source services are deployed.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any, Callable, Mapping

MAX_GUARDIAN_DECISION_BYTES = 65536

NODE_IDS = frozenset({"NODE01", "NODE02", "NODE03", "NODE04"})
GUARDIAN_SCHEMA = "izakhono.node-independence/decision/v1"
SECRET_KEYS = frozenset({
    "password", "token", "api_key", "access_token", "refresh_token",
    "private_key", "client_secret", "secret",
})


def reject_secrets(value: Any, path: str = "metadata") -> None:
    if isinstance(value, Mapping):
        for key, child in value.items():
            if str(key).lower() in SECRET_KEYS:
                raise ValueError(f"secret field prohibited at {path}.{key}")
            reject_secrets(child, f"{path}.{key}")
    elif isinstance(value, (list, tuple)):
        for index, child in enumerate(value):
            reject_secrets(child, f"{path}[{index}]")


@dataclass(frozen=True)
class GuardianEvidence:
    node_id: str
    healthy: bool
    latency_ms: float | None
    observed_at_epoch: int
    source: str = "izakhono-node-guardian"


def parse_guardian_decision(payload: Mapping[str, Any]) -> list[GuardianEvidence]:
    """Accept only the existing Guardian decision schema and known logical IDs."""
    if payload.get("schema") != GUARDIAN_SCHEMA:
        raise ValueError("unsupported_guardian_schema")
    generated = payload.get("generated_at_epoch")
    if not isinstance(generated, int) or generated < 0:
        raise ValueError("invalid_guardian_timestamp")
    results = payload.get("results")
    if not isinstance(results, list) or len(results) > len(NODE_IDS):
        raise ValueError("invalid_guardian_results")
    evidence: list[GuardianEvidence] = []
    seen: set[str] = set()
    for item in results:
        if not isinstance(item, Mapping):
            raise ValueError("invalid_guardian_result")
        ident = item.get("id")
        if ident not in NODE_IDS or ident in seen:
            raise ValueError("unknown_or_duplicate_logical_node")
        seen.add(ident)
        healthy = item.get("healthy")
        if not isinstance(healthy, bool):
            raise ValueError("invalid_guardian_health_state")
        latency = item.get("latency_ms")
        if latency is not None and (not isinstance(latency, (int, float)) or latency < 0):
            raise ValueError("invalid_guardian_latency")
        evidence.append(GuardianEvidence(ident, healthy, float(latency) if latency is not None else None, generated))
    return evidence


def read_guardian_decision_file(path: str | Path) -> list[dict[str, Any]]:
    """Read a bounded, owner-configured Guardian decision file without following symlinks."""
    source = Path(path)
    if source.is_symlink() or not source.is_file():
        raise ValueError("guardian_decision_file_unavailable")
    size = source.stat().st_size
    if size < 2 or size > MAX_GUARDIAN_DECISION_BYTES:
        raise ValueError("guardian_decision_file_size_invalid")
    raw = source.read_bytes()
    if len(raw) != size:
        raise ValueError("guardian_decision_file_changed_during_read")
    payload = json.loads(raw)
    if not isinstance(payload, Mapping):
        raise ValueError("invalid_guardian_decision")
    return guardian_events(payload)


def guardian_events(payload: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Create minimal, secret-free SENTINEL event records from Guardian evidence."""
    return [{
        "type": "LOGICAL_NODE_HEALTH_OBSERVED",
        "node_id": item.node_id,
        "healthy": item.healthy,
        "latency_ms": item.latency_ms,
        "observed_at_epoch": item.observed_at_epoch,
        "source": item.source,
    } for item in parse_guardian_decision(payload)]


@dataclass(frozen=True)
class FortressStoreAuditEvent:
    """Shape-compatible event for the existing FORTRESS PostgreSQL store."""
    event_id: str
    job_id: str
    event_type: str
    state: str
    observed_at: str
    data: dict[str, Any]


def emit_fortress_store_audit(store: Any, *, job_id: str, tenant_id: str, operation_id: str, event_type: str, state: str, actor: str = "sentinel", adapter: str = "izakhono-sentinel", metadata: Mapping[str, Any] | None = None) -> str:
    """Append through an injected, already-authorized FORTRESS store instance."""
    required = (job_id, tenant_id, operation_id, event_type, state, actor, adapter)
    if not all(isinstance(value, str) and value.strip() for value in required):
        raise ValueError("fortress_audit_identity_fields_required")
    safe_data = dict(metadata or {})
    reject_secrets(safe_data)
    event_id = "audit_" + hashlib.sha256(f"{job_id}|{operation_id}|{event_type}".encode("utf-8")).hexdigest()
    event = FortressStoreAuditEvent(event_id, job_id, event_type, state, datetime.now(timezone.utc).isoformat(), safe_data)
    append = getattr(store, "append", None)
    if not callable(append):
        raise TypeError("fortress_store_must_expose_append")
    append(event=event, tenant_id=tenant_id, operation_id=operation_id, actor=actor, adapter=adapter)
    return event_id


def emit_fortress_audit(
    sink: Callable[[dict[str, Any]], None],
    *,
    event_id: str,
    event_type: str,
    actor: str,
    target_id: str,
    state: str,
    metadata: Mapping[str, Any] | None = None,
) -> None:
    """Bridge a SENTINEL event into an injected FORTRESS-compatible audit sink.

    The caller supplies the already-authorized sink; this function does not
    create credentials, connect to a database, or bypass FORTRESS.
    """
    if not all(isinstance(v, str) and v.strip() for v in (event_id, event_type, actor, target_id, state)):
        raise ValueError("audit_identity_fields_required")
    if target_id not in NODE_IDS and not target_id.startswith("service:"):
        raise ValueError("audit_target_not_allowlisted")
    safe_metadata = dict(metadata or {})
    reject_secrets(safe_metadata)
    record = {
        "event_id": event_id,
        "event_type": event_type,
        "actor": actor,
        "target_id": target_id,
        "state": state,
        "metadata": safe_metadata,
    }
    sink(record)
