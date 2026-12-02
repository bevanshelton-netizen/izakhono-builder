#!/usr/bin/env python3
"""Deploy AI/VIBE through IZAKHONO CONTROL and NODE.

Owned IZAKHONO CODE is attempted first. GitHub is a source-mirror fallback
only when the owned repository or requested revision is missing. The runtime
remains the IZAKHONO NODE deployment fabric.
"""
import hashlib
import ipaddress
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

PROFILE = Path(__file__).resolve().parents[1] / "izakhono-node" / "profiles" / "izakhono-ai-vibe-20.staging.json"
APP = "izakhono-ai-vibe-20"
REPOSITORY = "izakhono-builder"
TERMINAL = {"succeeded", "failed", "timed_out", "interrupted"}
SOURCE_MISSING_MARKERS = (
    "repository does not exist", "repository not found", "couldn't find remote ref",
    "pathspec", "not a valid object name", "reference is not a tree", "does not appear to be a git repository",
)


def request(base, token, path, payload=None, timeout=20):
    data = None if payload is None else json.dumps(payload, separators=(",", ":")).encode()
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base.rstrip("/") + path, data=data, headers=headers, method="GET" if data is None else "POST")
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read())


def wait_for_job(base, token, job_id):
    deadline = time.monotonic() + 2850
    while time.monotonic() < deadline:
        result = request(base, token, f"/v1/jobs/{job_id}", timeout=20)
        status = str(result.get("status") or "").lower()
        if status in TERMINAL:
            return result
        time.sleep(5)
    raise TimeoutError("NODE deployment job did not reach a terminal state")


def deploy(base, token, profile, ref, source):
    job = dict(profile)
    job.update({"source": source, "repository": REPOSITORY, "app": APP, "ref": ref, "environment": "staging"})
    job["idempotency_key"] = hashlib.sha256(f"{APP}:staging:{ref}:{source}".encode()).hexdigest()[:32]
    accepted = request(base, token, "/v1/deploy", job, timeout=30)
    job_id = accepted.get("id")
    if not job_id:
        raise RuntimeError("CONTROL did not return a deployment job identifier")
    print(f"NODE job accepted: {job_id} via {source}")
    result = wait_for_job(base, token, job_id)
    status = str(result.get("status") or "").lower()
    if status != "succeeded":
        output = str(result.get("output") or "").lower()
        if source == "izakhono-code" and any(marker in output for marker in SOURCE_MISSING_MARKERS):
            print("Owned CODE source/revision unavailable; trying the approved GitHub source-mirror fallback.")
            return deploy(base, token, profile, ref, "github-mirror")
        raise RuntimeError(f"NODE deployment ended with status {status or 'unknown'}")
    print(json.dumps({
        "ok": True, "app": APP, "commit": ref, "status": status,
        "node_id": result.get("node_id"), "proof_sha256": result.get("proof_sha256"),
        "source": source
    }, separators=(",", ":")))
    return result


def validate_control_url(value):
    parsed = urlparse(value)
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise SystemExit("IZAKHONO_CONTROL_URL must be a clean service URL without embedded credentials or query data.")
    if parsed.scheme == "https":
        return value.rstrip("/")
    if parsed.scheme != "http":
        raise SystemExit("IZAKHONO_CONTROL_URL must use HTTPS or a private HTTP address.")
    host = parsed.hostname.lower()
    try:
        address = ipaddress.ip_address(host)
        if address.is_private or address.is_loopback or address.is_link_local:
            return value.rstrip("/")
    except ValueError:
        if host.endswith(".internal") or host.endswith(".local") or "." not in host:
            return value.rstrip("/")
    raise SystemExit("Plain HTTP is permitted only for private IZAKHONO CONTROL addresses; do not expose management traffic publicly.")


def main():
    base = os.getenv("IZAKHONO_CONTROL_URL", "").strip()
    token = os.getenv("IZAKHONO_CONTROL_TOKEN", "").strip()
    ref = os.getenv("GITHUB_SHA", "").strip().lower()
    if not base or not token:
        raise SystemExit("IZAKHONO_CONTROL_URL and IZAKHONO_CONTROL_TOKEN GitHub secrets are required.")
    base = validate_control_url(base)
    if len(ref) != 40 or any(ch not in "0123456789abcdef" for ch in ref):
        raise SystemExit("GITHUB_SHA must be a full immutable 40-character commit SHA.")
    try:
        profile = json.loads(PROFILE.read_text(encoding="utf-8"))
        deploy(base, token, profile, ref, "izakhono-code")
    except urllib.error.HTTPError as exc:
        raise SystemExit(f"IZAKHONO CONTROL returned HTTP {exc.code}.") from None
    except Exception as exc:
        raise SystemExit(f"IZAKHONO NODE staging deployment failed: {type(exc).__name__}.") from None


if __name__ == "__main__":
    main()
