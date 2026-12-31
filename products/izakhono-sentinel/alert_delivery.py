"""Safe notification adapter for SENTINEL incident transitions.

The owner runtime injects a notifier backed by IZAKHONO ONE's notification
service. SENTINEL emits in-app alerts only; it never chooses external email,
SMS, push or webhook recipients and never owns delivery credentials.
"""
from __future__ import annotations

from hashlib import sha256
import re
from typing import Any, Callable, Mapping

ALLOWED_EVENTS = frozenset({"INCIDENT_OPENED", "INCIDENT_RESOLVED"})
ALLOWED_SEVERITIES = frozenset({"INFO", "WARNING", "CRITICAL"})


def build_incident_notification(event: Mapping[str, Any]) -> tuple[dict[str, Any], str]:
    event_type = event.get("type")
    if event_type not in ALLOWED_EVENTS:
        raise ValueError("unsupported_incident_transition")
    incident_id = event.get("id")
    target_id = event.get("target_id")
    if not isinstance(incident_id, str) or not incident_id.startswith("inc_"):
        raise ValueError("invalid_incident_identity")
    if not isinstance(target_id, str):
        raise ValueError("invalid_incident_target")
    if target_id not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
        slug = target_id.removeprefix("service:")
        if not target_id.startswith("service:") or not re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,63}", slug):
            raise ValueError("invalid_incident_target")
    severity = event.get("severity", "WARNING")
    if severity not in ALLOWED_SEVERITIES:
        raise ValueError("invalid_incident_severity")
    transition_time = event.get("opened_at") if event_type == "INCIDENT_OPENED" else event.get("resolved_at")
    if not isinstance(transition_time, str) or not transition_time:
        raise ValueError("incident_transition_timestamp_required")
    idempotency_key = "sentinel-alert-" + sha256(
        f"{incident_id}|{event_type}|{transition_time}".encode("utf-8")
    ).hexdigest()
    opened = event_type == "INCIDENT_OPENED"
    target_label = target_id
    notification = {
        "id": idempotency_key,
        "type": "alert" if opened else "success",
        "title": ("SENTINEL incident: " if opened else "SENTINEL recovered: ") + target_label,
        "body": (
            "A monitored IZAKHONO service or logical node requires attention."
            if opened else
            "The monitored IZAKHONO service or logical node has recovered."
        ),
        "service": "sentinel",
        "priority": "urgent" if opened and severity == "CRITICAL" else ("high" if opened else "normal"),
        "channels": ["in_app"],
        "correlationId": incident_id,
        "delivered": False,
    }
    return notification, idempotency_key


def dispatch_incident_alert(notifier: Callable[..., Any] | None,
                            event: Mapping[str, Any]) -> bool:
    """Dispatch via an injected owner notifier; return False on absence/failure."""
    if notifier is None:
        return False
    notification, idempotency_key = build_incident_notification(event)
    try:
        result = notifier(notification, idempotency_key=idempotency_key)
    except Exception:
        return False
    if result is True:
        return True
    if isinstance(result, Mapping):
        return result.get("delivered") is True or result.get("status") == "delivered"
    return False
