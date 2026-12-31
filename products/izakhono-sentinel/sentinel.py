#!/usr/bin/env python3
"""IZAKHONO SENTINEL v1: owned-first, read-only infrastructure observability."""
from __future__ import annotations

import hashlib
import importlib.util
import sys
import hmac
import json
import math
import os
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from agent_security import AgentCredentialStore

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = Path(os.getenv("IZAKHONO_SENTINEL_CONFIG", ROOT / "sentinel.config.json"))
STATE_PATH = Path(os.getenv("IZAKHONO_SENTINEL_STATE", "/tmp/izakhono-sentinel"))
TOKEN = os.getenv("IZAKHONO_SENTINEL_TOKEN", "")
HOST = os.getenv("IZAKHONO_SENTINEL_HOST", "127.0.0.1")
PORT = int(os.getenv("IZAKHONO_SENTINEL_PORT", "8787"))
LOCK = threading.RLock()
JOURNAL_LOCK = threading.Lock()
STATE_PATH.mkdir(parents=True, exist_ok=True)
EVENTS = STATE_PATH / "events.jsonl"
LATEST = STATE_PATH / "latest.json"
STATE = {"started_at": datetime.now(timezone.utc).isoformat(), "checks": {}, "nodes": {}, "incidents": {}, "last_run": None}
FORTRESS_AUDIT = {"store": None, "tenant_id": None, "job_id": None, "actor": "sentinel", "last_success": None, "last_error": None, "persisted": 0, "failed": 0}
AGENT_CREDENTIALS = AgentCredentialStore(STATE_PATH / "security")
DATA_STORE = {"store": None, "last_success": None, "last_error": None, "persisted": 0, "failed": 0}
NOTIFICATIONS = {"dispatcher": None, "last_success": None, "last_error": None, "delivered": 0, "failed": 0}



def valid_metric_map(metrics):
    """Validate telemetry numbers without accepting NaN, infinity or booleans."""
    metric_keys = {
        "load_1m", "load_5m", "load_15m",
        "memory_total_bytes", "memory_available_bytes",
        "disk_total_bytes", "disk_free_bytes", "uptime_seconds",
    }
    return (
        isinstance(metrics, dict)
        and not (set(metrics) - metric_keys)
        and all(
            not isinstance(value, bool)
            and isinstance(value, (int, float))
            and math.isfinite(value)
            and value >= 0
            for value in metrics.values()
        )
    )



def utc_now():
    return datetime.now(timezone.utc).isoformat()


def load_config():
    data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    if data.get("schema") != "izakhono.sentinel.config/v1":
        raise ValueError("Unsupported SENTINEL config schema")
    guardian = data.get("guardian", {})
    if guardian.get("enabled") and not (isinstance(guardian.get("decision_file"), str) and guardian["decision_file"].strip()):
        raise ValueError("Enabled GUARDIAN integration requires decision_file")
    seen = set()
    for target in data.get("targets", []):
        ident = str(target.get("id", "")).strip()
        if not ident or ident in seen:
            raise ValueError("Every target requires a unique non-empty id")
        seen.add(ident)
        parsed = urlparse(target.get("url", ""))
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError(f"Target {ident} must have an explicit HTTP(S) URL")
        if target.get("enabled") and not target.get("owner"):
            raise ValueError(f"Enabled target {ident} requires an owner")
    return data


def attach_data_store(store):
    """Attach an already-authorized IZAKHONO DATA adapter; SENTINEL never connects itself."""
    if not callable(getattr(store, "append_event", None)) or not callable(getattr(store, "upsert_node", None)):
        raise TypeError("sentinel_data_store_contract_required")
    with LOCK:
        DATA_STORE.update({"store": store, "last_error": None})
    return True



def attach_notification_dispatcher(notifier):
    """Attach an IZAKHONO ONE notification callback supplied by the owner runtime."""
    if not callable(notifier):
        raise TypeError("sentinel_notification_dispatcher_contract_required")
    with LOCK:
        NOTIFICATIONS.update({"dispatcher": notifier, "last_error": None})
    return True



def persist_data_event(record):
    store = DATA_STORE.get("store")
    if store is None:
        return False
    try:
        store.append_event(record)
        with LOCK:
            DATA_STORE["last_success"] = utc_now()
            DATA_STORE["last_error"] = None
            DATA_STORE["persisted"] += 1
        return True
    except Exception as exc:
        with LOCK:
            DATA_STORE["last_error"] = type(exc).__name__
            DATA_STORE["failed"] += 1
        return False


def persist_data_node(node):
    store = DATA_STORE.get("store")
    if store is None:
        return False
    try:
        store.upsert_node(node)
        with LOCK:
            DATA_STORE["last_success"] = utc_now()
            DATA_STORE["last_error"] = None
        return True
    except Exception as exc:
        with LOCK:
            DATA_STORE["last_error"] = type(exc).__name__
            DATA_STORE["failed"] += 1
        return False



def verify_event_journal(path=None):
    """Verify the complete local evidence hash chain without exposing event data."""
    journal = Path(path) if path is not None else EVENTS
    previous = "GENESIS"
    count = 0
    try:
        if not journal.exists():
            return {"valid": True, "records": 0, "head_hash": previous, "failure_index": None}
        with journal.open("r", encoding="utf-8") as stream:
            for index, line in enumerate(stream, start=1):
                if not line.strip():
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                try:
                    record = json.loads(line)
                except (json.JSONDecodeError, TypeError):
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                if not isinstance(record, dict) or not isinstance(record.get("event"), dict):
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                if record.get("previous_hash") != previous:
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                supplied_hash = record.get("hash")
                if not isinstance(supplied_hash, str) or len(supplied_hash) != 64:
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                unsigned = {key: value for key, value in record.items() if key != "hash"}
                canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":"))
                expected = hashlib.sha256(canonical.encode()).hexdigest()
                if not hmac.compare_digest(supplied_hash, expected):
                    return {"valid": False, "records": count, "head_hash": previous, "failure_index": index}
                previous = supplied_hash
                count += 1
    except OSError:
        return {"valid": False, "records": count, "head_hash": previous, "failure_index": count + 1}
    return {"valid": True, "records": count, "head_hash": previous, "failure_index": None}



def _append_event_unlocked(event):
    """Append a hash-chained, secret-free evidence record to the owner-controlled journal."""
    guardian_integration_module().reject_secrets(event)
    integrity = verify_event_journal()
    if not integrity["valid"]:
        raise RuntimeError("sentinel_evidence_journal_integrity_failure")
    previous = "GENESIS"
    if EVENTS.exists():
        try:
            with EVENTS.open("rb") as stream:
                stream.seek(0, 2)
                size = stream.tell()
                stream.seek(max(0, size - 8192))
                lines = stream.read().decode("utf-8", "replace").splitlines()
            for line in reversed(lines):
                if line.strip():
                    previous = json.loads(line).get("hash", previous)
                    break
        except (OSError, ValueError):
            previous = "JOURNAL_READ_ERROR"
    record = {"at": utc_now(), "previous_hash": previous, "event": event}
    canonical = json.dumps(record, sort_keys=True, separators=(",", ":"))
    record["hash"] = hashlib.sha256(canonical.encode()).hexdigest()
    with EVENTS.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(record, sort_keys=True) + "\n")
    persist_fortress_event(record)
    persist_data_event(record)
    return record


def append_event(event):
    """Serialize journal writes and refuse to extend a tampered evidence chain."""
    with JOURNAL_LOCK:
        return _append_event_unlocked(event)


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: every destination must be separately allowlisted."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


SAFE_OPENER = urllib.request.build_opener(NoRedirectHandler)
MAX_PROBE_BYTES = 65536
MAX_NODE_REPORT_BYTES = 16384


def probe_target(target, timeout):
    started = time.monotonic()
    url = target["url"]
    parsed = urlparse(url)
    result = {
        "id": target["id"], "name": target.get("name", target["id"]),
        "url": url, "owner": target.get("owner"), "checked_at": utc_now(),
        "healthy": False, "status": None, "latency_ms": None, "error": None,
    }
    try:
        # Resolve only the configured hostname; never accept a host from the request.
        addresses = sorted({item[4][0] for item in socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)})
        request = urllib.request.Request(url, headers={"User-Agent": "IZAKHONO-SENTINEL/1.0"}, method="GET")
        try:
            response = SAFE_OPENER.open(request, timeout=timeout)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            status = int(response.status)
            response.read(MAX_PROBE_BYTES + 1)
        expected = target.get("expected_status", [200])
        result.update(status=status, healthy=status in expected, resolved_addresses=addresses)
        if parsed.scheme == "https":
            context = ssl.create_default_context()
            with socket.create_connection((parsed.hostname, parsed.port or 443), timeout=timeout) as raw:
                with context.wrap_socket(raw, server_hostname=parsed.hostname) as secure:
                    cert = secure.getpeercert()
                    result["tls"] = {"version": secure.version(), "not_after": cert.get("notAfter")}
                    if cert.get("notAfter"):
                        expires = ssl.cert_time_to_seconds(cert["notAfter"])
                        result["tls"]["days_remaining"] = int((expires - time.time()) // 86400)
                        if result["tls"]["days_remaining"] < 0:
                            result["healthy"] = False
                            result["error"] = "tls_certificate_expired"
        if not result["healthy"] and not result["error"]:
            result["error"] = "unexpected_http_status"
    except Exception as exc:
        result["error"] = f"{type(exc).__name__}: {str(exc)[:240]}"
    result["latency_ms"] = round((time.monotonic() - started) * 1000, 2)
    return result



def update_incident(target_id, result):
    """Maintain one open incident per unhealthy service; resolve on recovery."""
    incidents = STATE.setdefault("incidents", {})
    current = incidents.get(target_id)
    now = utc_now()
    if not result.get("healthy"):
        if current and current.get("status") == "OPEN":
            current["last_seen_at"] = now
            current["observations"] = int(current.get("observations", 1)) + 1
            current["last_error"] = result.get("error")
            return None
        incident_id = "inc_" + hashlib.sha256(target_id.encode("utf-8")).hexdigest()[:16]
        incident = {
            "id": incident_id, "target_id": target_id, "status": "OPEN",
            "severity": "CRITICAL" if result.get("error") == "tls_certificate_expired" else "WARNING",
            "opened_at": now, "last_seen_at": now, "resolved_at": None,
            "observations": 1, "last_error": result.get("error"),
        }
        incidents[target_id] = incident
        return {"type": "INCIDENT_OPENED", **incident}
    if current and current.get("status") == "OPEN":
        current["status"] = "RESOLVED"
        current["resolved_at"] = now
        current["last_seen_at"] = now
        return {"type": "INCIDENT_RESOLVED", "id": current["id"], "target_id": target_id, "resolved_at": now}
    return None




def guardian_integration_module():
    name = "_izakhono_sentinel_integrations"
    if name in sys.modules:
        return sys.modules[name]
    path = ROOT / "integrations.py"
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("SENTINEL integration module unavailable")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def ingest_guardian_decision(config, notifier=None):
    """Ingest a bounded GUARDIAN decision file only when explicitly enabled."""
    settings = config.get("guardian", {})
    if not settings.get("enabled", False):
        return []
    module = guardian_integration_module()
    events = module.read_guardian_decision_file(settings["decision_file"])
    with LOCK:
        for event in events:
            ident = event["node_id"]
            previous = STATE["nodes"].get(ident, {})
            node = {
                "id": ident,
                "healthy": event["healthy"],
                "latency_ms": event["latency_ms"],
                "observed_at_epoch": event["observed_at_epoch"],
                "source": event["source"],
            }
            STATE["nodes"][ident] = node
            persist_data_node(node)
            if previous.get("healthy") != node["healthy"]:
                append_event({"type": "LOGICAL_NODE_STATE_CHANGE", **node})
            incident_event = update_incident(ident, {"healthy": node["healthy"], "error": None if node["healthy"] else "guardian_node_unhealthy"})
            if incident_event:
                append_event(incident_event)
                if (notifier is not None or NOTIFICATIONS["dispatcher"] is not None) and not dispatch_incident_notification(notifier, incident_event):
                    append_event({"type": "ALERT_DELIVERY_DEFERRED", "incident_id": incident_event["id"], "target_id": ident, "channel": "in_app"})
    return events





def alert_delivery_module():
    """Load the in-app notification adapter for the injected IZAKHONO ONE notifier."""
    name = "_izakhono_sentinel_alert_delivery"
    if name in sys.modules:
        return sys.modules[name]
    path = ROOT / "alert_delivery.py"
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("SENTINEL alert delivery module unavailable")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def dispatch_incident_notification(notifier, incident_event):
    """Send a minimised in-app transition through the injected owner notifier."""
    sink = notifier or NOTIFICATIONS.get("dispatcher")
    if sink is None:
        return False
    try:
        module = alert_delivery_module()
        delivered = module.dispatch_incident_alert(sink, incident_event)
    except Exception as exc:
        delivered = False
        error = type(exc).__name__
    else:
        error = None if delivered else "delivery_not_confirmed"
    with LOCK:
        if delivered:
            NOTIFICATIONS["last_success"] = utc_now()
            NOTIFICATIONS["last_error"] = None
            NOTIFICATIONS["delivered"] += 1
        else:
            NOTIFICATIONS["last_error"] = error
            NOTIFICATIONS["failed"] += 1
    return delivered



def owned_runtime_integration_module():
    """Load the read-only IZAKHONO ONE owner-runtime bridge."""
    name = "_izakhono_sentinel_owned_runtime"
    if name in sys.modules:
        return sys.modules[name]
    path = ROOT / "owned_runtime.py"
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("SENTINEL owner-runtime module unavailable")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def ingest_owned_runtime(rpc, notifier=None):
    """Ingest the existing IZAKHONO ONE node/service registries read-only.

    The owner runtime supplies an already-authorized RPC callable. This
    function never creates credentials or invokes the node-job execution API.
    """
    module = owned_runtime_integration_module()
    snapshot = module.read_owned_runtime(rpc)
    events = []
    with LOCK:
        for evidence in snapshot["nodes"]:
            ident = evidence["id"]
            previous = STATE["nodes"].get(ident, {})
            node = {
                "id": ident,
                "healthy": evidence["healthy"],
                "latency_ms": evidence["latency_ms"],
                "observed_at_epoch": snapshot["observed_at_epoch"],
                "source": "izakhono-one-owner-runtime",
            }
            STATE["nodes"][ident] = node
            persist_data_node(node)
            if previous.get("healthy") != node["healthy"]:
                append_event({"type": "LOGICAL_NODE_STATE_CHANGE", **node})
            incident_event = update_incident(
                ident,
                {"healthy": node["healthy"], "error": None if node["healthy"] else "owner_runtime_node_unhealthy"},
            )
            if incident_event:
                append_event(incident_event)
                if (notifier is not None or NOTIFICATIONS["dispatcher"] is not None) and not dispatch_incident_notification(notifier, incident_event):
                    append_event({"type": "ALERT_DELIVERY_DEFERRED", "incident_id": incident_event["id"], "target_id": ident, "channel": "in_app"})
            events.append(node)

        for service in snapshot["services"]:
            target = "service:" + service["service_slug"]
            event = {
                "type": "OWNED_SERVICE_STATE_OBSERVED",
                "target_id": target,
                "enabled": service["enabled"],
                "state": service["state"],
                "health": service["health"],
                "healthy": service["healthy"],
                "version": service["version"],
                "last_check_at": service["last_check_at"],
                "observed_at_epoch": snapshot["observed_at_epoch"],
            }
            append_event(event)
            incident_event = update_incident(
                target,
                {"healthy": service["healthy"], "error": None if service["healthy"] else "owned_service_unhealthy"},
            )
            if incident_event:
                append_event(incident_event)
                if (notifier is not None or NOTIFICATIONS["dispatcher"] is not None) and not dispatch_incident_notification(notifier, incident_event):
                    append_event({"type": "ALERT_DELIVERY_DEFERRED", "incident_id": incident_event["id"], "target_id": target, "channel": "in_app"})
            events.append(event)
    return {"snapshot": snapshot, "events": events}


def attach_fortress_audit_store(store, *, tenant_id, job_id, actor="sentinel"):
    """Attach an already-authorized FORTRESS store supplied by the owning runtime.

    A Provisioner PostgresJobStore may be passed; its existing fortress_audit
    member is reused. SENTINEL never opens a database connection or initializes
    a schema. The owner runtime supplies tenant/job identity explicitly.
    """
    if not all(isinstance(value, str) and value.strip() for value in (tenant_id, job_id, actor)):
        raise ValueError("fortress_runtime_identity_required")
    sink = getattr(store, "fortress_audit", store)
    if not callable(getattr(sink, "append", None)):
        raise TypeError("fortress_store_must_expose_append")
    with LOCK:
        FORTRESS_AUDIT.update({
            "store": sink, "tenant_id": tenant_id, "job_id": job_id, "actor": actor,
            "last_error": None,
        })
    return True


def persist_fortress_event(record):
    """Mirror local evidence to FORTRESS when an owner runtime injected a store."""
    settings = FORTRESS_AUDIT
    sink = settings.get("store")
    if sink is None:
        return False
    try:
        module = guardian_integration_module()
        event = record.get("event", {})
        event_type = event.get("type", "SENTINEL_EVENT")
        operation_id = "sentinel_" + record["hash"]
        module.emit_fortress_store_audit(
            sink,
            job_id=settings["job_id"],
            tenant_id=settings["tenant_id"],
            operation_id=operation_id,
            event_type=event_type,
            state="OBSERVED",
            actor=settings["actor"],
            metadata={
                "journal_hash": record["hash"],
                "journal_previous_hash": record["previous_hash"],
                "event": event,
            },
        )
        with LOCK:
            FORTRESS_AUDIT["last_success"] = utc_now()
            FORTRESS_AUDIT["last_error"] = None
            FORTRESS_AUDIT["persisted"] += 1
        return True
    except Exception as exc:
        with LOCK:
            FORTRESS_AUDIT["last_error"] = type(exc).__name__
            FORTRESS_AUDIT["failed"] += 1
        return False


def run_probes(notifier=None):
    config = load_config()
    timeout = max(1, min(int(config.get("request_timeout_seconds", 5)), 20))
    results = {}
    for target in config.get("targets", []):
        if target.get("enabled"):
            results[target["id"]] = probe_target(target, timeout)
    ingest_guardian_decision(config, notifier=notifier)
    with LOCK:
        previous = STATE["checks"]
        STATE["checks"] = results
        STATE["last_run"] = utc_now()
        for ident, result in results.items():
            old = previous.get(ident, {}).get("healthy")
            if old != result["healthy"]:
                append_event({"type": "SERVICE_STATE_CHANGE", "target_id": ident, "healthy": result["healthy"], "error": result.get("error")})
            incident_event = update_incident(ident, result)
            if incident_event:
                append_event(incident_event)
                if (notifier is not None or NOTIFICATIONS["dispatcher"] is not None) and not dispatch_incident_notification(notifier, incident_event):
                    append_event({"type": "ALERT_DELIVERY_DEFERRED", "incident_id": incident_event["id"], "target_id": ident, "channel": "in_app"})
        snapshot = snapshot_state()
        LATEST.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
    return snapshot


def snapshot_state():
    with LOCK:
        checks = list(STATE["checks"].values())
        return {
            "service": "IZAKHONO SENTINEL", "version": "1.0.0",
            "generated_at": utc_now(), "last_run": STATE["last_run"],
            "summary": {"configured": len(checks), "healthy": sum(1 for x in checks if x["healthy"]), "unhealthy": sum(1 for x in checks if not x["healthy"])},
            "checks": checks, "logical_nodes": list(STATE["nodes"].values()), "incidents": list(STATE.get("incidents", {}).values()),
            "mode": "READ_ONLY_OBSERVABILITY",
            "fortress_audit": {key: FORTRESS_AUDIT[key] for key in ("last_success", "last_error", "persisted", "failed")} | {"enabled": FORTRESS_AUDIT["store"] is not None},
            "data_store": {key: DATA_STORE[key] for key in ("last_success", "last_error", "persisted", "failed")} | {"enabled": DATA_STORE["store"] is not None},
            "notifications": {key: NOTIFICATIONS[key] for key in ("last_success", "last_error", "delivered", "failed")} | {"enabled": NOTIFICATIONS["dispatcher"] is not None},
        }


def recent_events(limit=100):
    if not EVENTS.exists():
        return []
    lines = EVENTS.read_text(encoding="utf-8").splitlines()[-max(1, min(limit, 500)):]
    return [json.loads(line) for line in reversed(lines) if line.strip()]


class Handler(BaseHTTPRequestHandler):
    server_version = "IZAKHONO-SENTINEL/1.0"

    def log_message(self, *_):
        return

    def send_json(self, status, payload):
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self):
        supplied = self.headers.get("Authorization", "")
        return bool(TOKEN) and hmac.compare_digest(supplied, "Bearer " + TOKEN)

    def do_GET(self):
        if self.path == "/healthz":
            return self.send_json(200, {"ok": True, "service": "izakhono-sentinel"})
        if self.path == "/console":
            try:
                body = (ROOT / "console.html").read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except OSError:
                return self.send_json(503, {"error": "console_unavailable"})
        if not self.authorized():
            return self.send_json(401, {"error": "unauthorized"})
        if self.path == "/api/v1/status":
            return self.send_json(200, snapshot_state())
        if self.path == "/api/v1/events":
            return self.send_json(200, {"events": recent_events()})
        if self.path == "/api/v1/evidence/verify":
            return self.send_json(200, {"journal": verify_event_journal()})
        if self.path == "/":
            return self.send_json(200, {"service": "IZAKHONO SENTINEL", "console": "/console", "api": "/api/v1/status"})
        return self.send_json(404, {"error": "not_found"})

    def do_POST(self):
        if self.path != "/api/v1/node-report" and not self.authorized():
            return self.send_json(401, {"error": "unauthorized"})
        if self.path == "/api/v1/probe":
            try:
                return self.send_json(200, run_probes())
            except Exception as exc:
                append_event({"type": "PROBE_RUN_FAILED", "error": str(exc)[:300]})
                return self.send_json(500, {"error": "probe_run_failed"})
        if self.path == "/api/v1/enroll":
            try:
                raw_length = self.headers.get("Content-Length")
                if raw_length is None or not raw_length.isdigit() or int(raw_length) > 4096:
                    return self.send_json(400, {"error": "invalid_enrollment_size"})
                body = self.rfile.read(int(raw_length))
                request_data = json.loads(body)
                ident = request_data.get("id") if isinstance(request_data, dict) else None
                config = load_config()
                allowed = {n["id"] for n in config.get("logical_nodes", []) if n.get("enabled")}
                if ident not in allowed:
                    return self.send_json(403, {"error": "node_not_allowlisted"})
                credential_id, agent_token = AGENT_CREDENTIALS.enroll(ident)
                append_event({"type": "AGENT_CREDENTIAL_ISSUED", "node_id": ident, "credential_id": credential_id})
                return self.send_json(201, {"credential_id": credential_id, "agent_token": agent_token, "node_id": ident, "delivery": "one_time_response; store securely in IZAKHONO VAULT"})
            except Exception:
                return self.send_json(400, {"error": "enrollment_rejected"})
        if self.path == "/api/v1/agents/revoke":
            try:
                raw_length = self.headers.get("Content-Length")
                if raw_length is None or not raw_length.isdigit() or int(raw_length) > 4096:
                    return self.send_json(400, {"error": "invalid_revocation_size"})
                body = self.rfile.read(int(raw_length))
                request_data = json.loads(body)
                ident = request_data.get("id") if isinstance(request_data, dict) else None
                if ident not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
                    return self.send_json(400, {"error": "invalid_logical_node"})
                revoked = AGENT_CREDENTIALS.revoke(ident)
                if revoked:
                    append_event({"type": "AGENT_CREDENTIAL_REVOKED", "node_id": ident})
                return self.send_json(200 if revoked else 404, {"revoked": revoked, "node_id": ident})
            except Exception:
                return self.send_json(400, {"error": "revocation_rejected"})
        if self.path == "/api/v1/node-report":
            try:
                raw_length = self.headers.get("Content-Length")
                if raw_length is None or not raw_length.isdigit():
                    return self.send_json(400, {"error": "invalid_content_length"})
                size = int(raw_length)
                if size < 2 or size > MAX_NODE_REPORT_BYTES:
                    return self.send_json(413 if size > MAX_NODE_REPORT_BYTES else 400, {"error": "invalid_node_report_size"})
                raw = self.rfile.read(size)
                if len(raw) != size:
                    return self.send_json(400, {"error": "incomplete_node_report"})
                report = json.loads(raw)
                if not isinstance(report, dict):
                    return self.send_json(400, {"error": "invalid_node_report"})
                ident = report.get("id")
                authorization = self.headers.get("Authorization", "")
                supplied_token = authorization[7:] if authorization.startswith("Bearer ") else ""
                if not AGENT_CREDENTIALS.verify(
                    ident, supplied_token, raw,
                    self.headers.get("X-Sentinel-Timestamp", ""),
                    self.headers.get("X-Sentinel-Nonce", ""),
                    self.headers.get("X-Sentinel-Signature", ""),
                ):
                    return self.send_json(401, {"error": "agent_authentication_failed"})
                healthy = report.get("healthy")
                role = report.get("role")
                runtime_binding = report.get("runtime_binding")
                identity_type = report.get("identity_type")
                metrics = report.get("metrics", {})
                if not isinstance(ident, str) or not isinstance(healthy, bool):
                    return self.send_json(400, {"error": "invalid_node_report_fields"})
                if role is not None and (not isinstance(role, str) or len(role) > 80):
                    return self.send_json(400, {"error": "invalid_node_report_fields"})
                if runtime_binding is not None and (not isinstance(runtime_binding, str) or not runtime_binding.strip() or len(runtime_binding) > 120):
                    return self.send_json(400, {"error": "invalid_node_report_fields"})
                if identity_type not in (None, "software-runtime"):
                    return self.send_json(400, {"error": "invalid_node_report_identity_type"})
                if not valid_metric_map(metrics):
                    return self.send_json(400, {"error": "invalid_node_report_metrics"})
                config = load_config()
                allowed = {n["id"] for n in config.get("logical_nodes", []) if n.get("enabled")}
                if ident not in allowed:
                    return self.send_json(403, {"error": "node_not_allowlisted"})
                safe = {"id": ident, "role": role, "healthy": healthy, "reported_at": utc_now(), "source": "authenticated-node-report", "identity_type": "software-runtime", "runtime_host_is_separate": True, "runtime_binding": runtime_binding, "metrics": metrics}
                with LOCK:
                    STATE["nodes"][ident] = safe
                persist_data_node(safe)
                append_event({"type": "LOGICAL_NODE_REPORT", "report": safe})
                return self.send_json(202, {"accepted": True, "node": safe})
            except Exception:
                return self.send_json(400, {"error": "invalid_node_report"})
        return self.send_json(404, {"error": "not_found"})


def scheduler_loop():
    """Run configured probes continuously; the interval is bounded by policy."""
    while True:
        try:
            config = load_config()
            run_probes()
            interval = max(15, min(int(config.get("interval_seconds", 60)), 3600))
        except Exception as exc:
            append_event({"type": "SCHEDULER_ERROR", "error": str(exc)[:300]})
            interval = 60
        time.sleep(interval)


def validate_production_runtime():
    if DATA_STORE.get("store") is None:
        raise RuntimeError("owner_runtime_database_not_attached")
    if not STATE_PATH.is_absolute() or STATE_PATH.is_symlink():
        raise RuntimeError("owner_runtime_state_directory_invalid")
    if any(part in {"tmp", "var_tmp"} for part in STATE_PATH.resolve().parts):
        raise RuntimeError("temporary_state_directory_forbidden")
    if not STATE_PATH.is_dir() or (STATE_PATH.stat().st_mode & 0o777) != 0o700:
        raise RuntimeError("owner_runtime_state_directory_must_be_private")
    return True


def main():
    if not TOKEN or len(TOKEN) < 24:
        raise SystemExit("Set IZAKHONO_SENTINEL_TOKEN to a random secret of at least 24 characters")
    try:
        validate_production_runtime()
    except RuntimeError as exc:
        raise SystemExit(f"SENTINEL owner-runtime release gate failed: {exc}") from exc
    load_config()
    threading.Thread(target=scheduler_loop, name="sentinel-scheduler", daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"IZAKHONO SENTINEL listening on {HOST}:{PORT}; continuous read-only monitoring enabled")
    server.serve_forever()


if __name__ == "__main__":
    main()
