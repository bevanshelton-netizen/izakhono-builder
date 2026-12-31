#!/usr/bin/env python3
"""IZAKHONO SENTINEL runtime agent.

The agent reports bounded operational metrics for an explicitly configured
logical software node. It does not execute remote commands or accept commands.
"""
from __future__ import annotations

import json
import math
import secrets
import time
import os
import shutil
import urllib.error
import urllib.request
from pathlib import Path
from datetime import datetime, timezone

from agent_security import sign_request

MAX_RESPONSE_BYTES = 4096
ALLOWED_METRICS = {
    "load_1m", "load_5m", "load_15m",
    "memory_total_bytes", "memory_available_bytes",
    "disk_total_bytes", "disk_free_bytes", "uptime_seconds",
}


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def collect_metrics(root: str = "/") -> dict:
    metrics = {}
    try:
        loads = os.getloadavg()
        metrics.update(load_1m=round(loads[0], 3), load_5m=round(loads[1], 3), load_15m=round(loads[2], 3))
    except (AttributeError, OSError):
        pass
    try:
        values = {}
        for line in Path("/proc/meminfo").read_text().splitlines():
            key, raw = line.split(":", 1)
            if key in ("MemTotal", "MemAvailable"):
                values[key] = int(raw.strip().split()[0]) * 1024
        if "MemTotal" in values:
            metrics["memory_total_bytes"] = values["MemTotal"]
        if "MemAvailable" in values:
            metrics["memory_available_bytes"] = values["MemAvailable"]
    except (OSError, ValueError, IndexError):
        pass
    try:
        usage = shutil.disk_usage(root)
        metrics.update(disk_total_bytes=usage.total, disk_free_bytes=usage.free)
    except OSError:
        pass
    try:
        metrics["uptime_seconds"] = int(float(Path("/proc/uptime").read_text().split()[0]))
    except (OSError, ValueError, IndexError):
        pass
    return {key: value for key, value in metrics.items() if key in ALLOWED_METRICS and isinstance(value, (int, float)) and value >= 0}


def build_report(config: dict, metrics: dict | None = None) -> dict:
    node_id = config.get("logical_node_id")
    role = config.get("role")
    runtime_binding = config.get("runtime_binding")
    if not isinstance(node_id, str) or node_id not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
        raise ValueError("logical_node_id_not_allowlisted")
    if not isinstance(role, str) or not role.strip() or len(role) > 80:
        raise ValueError("role_required")
    if not isinstance(runtime_binding, str) or not runtime_binding.strip() or len(runtime_binding) > 120:
        raise ValueError("runtime_binding_required")
    safe_metrics = metrics if metrics is not None else collect_metrics(config.get("disk_path", "/"))
    if not isinstance(safe_metrics, dict) or set(safe_metrics) - ALLOWED_METRICS:
        raise ValueError("metrics_not_allowlisted")
    for key, value in safe_metrics.items():
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError("invalid_metric_value")
    return {
        "id": node_id,
        "role": role,
        "healthy": True,
        "runtime_binding": runtime_binding,
        "identity_type": "software-runtime",
        "runtime_host_is_separate": True,
        "observed_at": utc_now(),
        "metrics": safe_metrics,
    }


def send_report(endpoint: str, token: str, report: dict, timeout: int = 8) -> dict:
    if not endpoint.startswith("https://") and not endpoint.startswith("http://127.0.0.1:") and not endpoint.startswith("http://localhost:"):
        raise ValueError("endpoint_must_use_https")
    if not isinstance(token, str) or len(token) < 24:
        raise ValueError("agent_token_too_short")
    body = json.dumps(report, separators=(",", ":")).encode()
    timestamp = str(int(time.time()))
    nonce = secrets.token_urlsafe(24)
    signature = sign_request(token, body, timestamp=timestamp, nonce=nonce)
    request = urllib.request.Request(
        endpoint.rstrip("/") + "/api/v1/node-report",
        data=body,
        headers={
            "Authorization": "Bearer " + token,
            "X-Sentinel-Timestamp": timestamp,
            "X-Sentinel-Nonce": nonce,
            "X-Sentinel-Signature": signature,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=max(2, min(timeout, 20))) as response:
        if response.status not in (200, 202):
            raise RuntimeError("sentinel_rejected_report")
        raw = response.read(MAX_RESPONSE_BYTES + 1)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise RuntimeError("sentinel_response_too_large")
        return json.loads(raw)


def main():
    config_path = Path(os.getenv("IZAKHONO_SENTINEL_AGENT_CONFIG", "/etc/izakhono/sentinel-agent.json"))
    config = json.loads(config_path.read_text(encoding="utf-8"))
    endpoint = os.getenv("IZAKHONO_SENTINEL_URL", config.get("sentinel_url", ""))
    token = os.getenv("IZAKHONO_SENTINEL_AGENT_TOKEN", "")
    interval = max(30, min(int(config.get("interval_seconds", 60)), 3600))
    while True:
        try:
            result = send_report(endpoint, token, build_report(config))
            print(json.dumps({"at": utc_now(), "accepted": result.get("accepted", False), "node": config["logical_node_id"]}))
        except Exception as exc:
            print(json.dumps({"at": utc_now(), "accepted": False, "error": type(exc).__name__}))
        time.sleep(interval)


if __name__ == "__main__":
    main()
