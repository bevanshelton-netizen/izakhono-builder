from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Any


def send_heartbeat(
    base_url: str,
    token: str,
    node_id: str = "node01",
    version: str = "0.2.0",
    timeout: float = 5.0,
) -> dict[str, Any]:
    if not token:
        raise ValueError("SUPER_CLOUD_SUPERVISOR_TOKEN is required")
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,62}", node_id):
        raise ValueError("node_id must be a stable software-node identifier")
    if not base_url.startswith(("http://", "https://")):
        raise ValueError("NODE01_SUPER_CLOUD_URL must use http:// or https://")
    url = base_url.rstrip("/") + "/v1/supervisor/heartbeat"
    payload = {
        "node_id": node_id,
        "node_type": "software",
        "status": "healthy",
        "version": version,
        "roles": ["chief-supervisor", "portfolio-orchestrator", "software-node"],
        "capabilities": {
            "heartbeat": True,
            "read_only_reporting": True,
            "physical_hardware_registration": False,
        },
    }
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            result = json.loads(response.read().decode("utf-8"))
            if response.status != 202 or result.get("accepted") is not True:
                raise RuntimeError("Super Cloud did not accept the NODE01 heartbeat")
            return result
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403, 503):
            raise RuntimeError(f"Super Cloud supervisor endpoint rejected the heartbeat (HTTP {exc.code})") from None
        raise RuntimeError(f"Super Cloud supervisor endpoint returned HTTP {exc.code}") from None
    except urllib.error.URLError:
        raise RuntimeError("Super Cloud supervisor endpoint is unreachable") from None


def main() -> int:
    base_url = os.environ.get("NODE01_SUPER_CLOUD_URL", "http://super-cloud-control-plane:8180")
    token = os.environ.get("SUPER_CLOUD_SUPERVISOR_TOKEN", "")
    node_id = os.environ.get("NODE01_ID", "node01")
    interval = max(15, int(os.environ.get("NODE01_HEARTBEAT_INTERVAL_SECONDS", "30")))
    once = "--once" in sys.argv[1:]
    if not token:
        print("NODE01 heartbeat not started: supervisor token is not configured", file=sys.stderr)
        return 2
    while True:
        try:
            receipt = send_heartbeat(base_url, token, node_id=node_id)
            print(json.dumps({"status": "heartbeat-accepted", "node_id": receipt["node_id"], "last_heartbeat": receipt["last_heartbeat"]}), flush=True)
        except Exception as exc:
            print(json.dumps({"status": "heartbeat-failed", "node_id": node_id, "reason": str(exc)}), file=sys.stderr, flush=True)
            if once:
                return 1
        if once:
            return 0
        time.sleep(interval)


if __name__ == "__main__":
    raise SystemExit(main())
