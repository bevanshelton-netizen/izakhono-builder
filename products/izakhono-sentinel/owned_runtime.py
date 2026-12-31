"""Read-only bridge from SENTINEL to existing IZAKHONO ONE runtime RPCs.

The owner application injects an already-authorized RPC callable. This module
never creates credentials, opens network connections, provisions infrastructure,
or submits/executes jobs. It converts the established node/service registry into
a minimal health snapshot and GUARDIAN-compatible evidence.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable, Mapping
import time

NODE_IDS = frozenset({"NODE01", "NODE02", "NODE03", "NODE04"})
GUARDIAN_SCHEMA = "izakhono.node-independence/decision/v1"
NODE_RPC = "iz_one_node_control"


class OwnedRuntimeUnavailable(RuntimeError):
    """Raised when the injected owner runtime cannot provide safe evidence."""


def _unwrap(value: Any) -> Any:
    # Supabase-style RPC response objects expose .data; plain callables may
    # return the data directly. Do not unwrap arbitrary nested payloads.
    if hasattr(value, "data"):
        return value.data
    if isinstance(value, Mapping) and "data" in value and len(value) <= 3:
        return value["data"]
    return value


def _rows(value: Any, label: str) -> list[Mapping[str, Any]]:
    value = _unwrap(value)
    if value is None:
        return []
    if isinstance(value, Mapping):
        value = [value]
    if not isinstance(value, list) or any(not isinstance(row, Mapping) for row in value):
        raise OwnedRuntimeUnavailable(f"invalid_{label}_response")
    return value


def _rpc(rpc: Callable[[str, Mapping[str, Any]], Any], function: str,
         params: Mapping[str, Any]) -> Any:
    try:
        return _unwrap(rpc(function, params))
    except Exception as exc:
        raise OwnedRuntimeUnavailable(f"owner_runtime_rpc_failed:{function}") from exc


def read_owned_runtime(rpc: Callable[[str, Mapping[str, Any]], Any],
                       *, now_epoch: int | None = None) -> dict[str, Any]:
    """Read NODE01–NODE04 and owned service status using existing owner RPCs.

    Required RPC contract:
      rpc("iz_one_node_control", {"p_action":"node_list_all", ...})
      rpc("iz_one_node_control", {"p_action":"service_overview", ...})

    Only health-state fields are returned. Raw registry metadata, desired
    workloads, job inputs/results, credentials and tenant records are excluded.
    """
    if not callable(rpc):
        raise TypeError("authorized_owner_rpc_callable_required")
    params = {"p_node_id": None, "p_payload": {}}
    nodes = _rows(_rpc(rpc, NODE_RPC, {"p_action": "node_list_all", **params}), "node_list")
    overview = _rpc(rpc, NODE_RPC, {"p_action": "service_overview", **params})
    if not isinstance(overview, Mapping):
        raise OwnedRuntimeUnavailable("invalid_service_overview_response")

    observed = int(time.time()) if now_epoch is None else int(now_epoch)
    node_results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for node in nodes:
        ident = node.get("node_id")
        if ident not in NODE_IDS or ident in seen:
            continue
        seen.add(ident)
        state = node.get("state")
        health = node.get("health")
        security = node.get("security_posture")
        last_seen = node.get("last_seen_at")
        # Fail closed: a node is healthy only when every owner registry gate
        # is affirmative and a recent observation timestamp exists.
        fresh = False
        if isinstance(last_seen, str):
            try:
                stamp = datetime.fromisoformat(last_seen.replace("Z", "+00:00"))
                if stamp.tzinfo is None:
                    stamp = stamp.replace(tzinfo=timezone.utc)
                fresh = (observed - int(stamp.timestamp())) <= 90 and int(stamp.timestamp()) <= observed + 30
            except (ValueError, OverflowError):
                fresh = False
        healthy = state == "ready" and health == "healthy" and security == "ready" and fresh
        node_results.append({
            "id": ident,
            "healthy": healthy,
            "latency_ms": None,
        })

    contracts = _rows(overview.get("contracts", []), "service_contracts")
    runtimes = _rows(overview.get("runtime", []), "service_runtime")
    contract_by_slug = {r.get("service_slug"): r for r in contracts if isinstance(r.get("service_slug"), str)}
    runtime_by_slug = {r.get("service_slug"): r for r in runtimes if isinstance(r.get("service_slug"), str)}
    services: list[dict[str, Any]] = []
    for slug in sorted(set(contract_by_slug) | set(runtime_by_slug)):
        contract = contract_by_slug.get(slug, {})
        runtime = runtime_by_slug.get(slug, {})
        enabled = contract.get("enabled") is True
        state = runtime.get("state")
        health = runtime.get("health")
        services.append({
            "service_slug": slug,
            "enabled": enabled,
            "state": state if isinstance(state, str) else "unknown",
            "health": health if isinstance(health, str) else "unknown",
            "version": runtime.get("version") if isinstance(runtime.get("version"), str) else None,
            "last_check_at": runtime.get("last_check_at") if isinstance(runtime.get("last_check_at"), str) else None,
            "healthy": enabled and state == "verified" and health == "healthy",
        })

    return {
        "observed_at_epoch": observed,
        "nodes": sorted(node_results, key=lambda item: item["id"]),
        "services": services,
        "summary": {
            "nodes_known": len(node_results),
            "nodes_healthy": sum(1 for row in node_results if row["healthy"]),
            "services_enabled": sum(1 for row in services if row["enabled"]),
            "services_healthy": sum(1 for row in services if row["healthy"]),
        },
    }


def guardian_decision(snapshot: Mapping[str, Any]) -> dict[str, Any]:
    """Convert a validated owner-runtime snapshot to GUARDIAN's evidence schema."""
    observed = snapshot.get("observed_at_epoch")
    nodes = snapshot.get("nodes")
    if not isinstance(observed, int) or not isinstance(nodes, list):
        raise ValueError("invalid_owned_runtime_snapshot")
    results = []
    for item in nodes:
        if not isinstance(item, Mapping) or item.get("id") not in NODE_IDS or not isinstance(item.get("healthy"), bool):
            raise ValueError("invalid_owned_runtime_node")
        results.append({"id": item["id"], "healthy": item["healthy"], "latency_ms": None})
    return {"schema": GUARDIAN_SCHEMA, "generated_at_epoch": observed, "results": results}
