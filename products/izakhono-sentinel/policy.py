"""Typed action and incident policy for IZAKHONO SENTINEL.

This module deliberately does not execute infrastructure changes. It classifies
observations and rejects untyped or high-impact actions until a separately
authorized executor with approval, rollback and audit support is integrated.
"""
from dataclasses import dataclass
from enum import Enum


class Severity(str, Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class ActionClass(str, Enum):
    READ_ONLY = "read_only"
    REVERSIBLE = "reversible"
    DESTRUCTIVE = "destructive"


@dataclass(frozen=True)
class ActionProposal:
    action_type: str
    action_class: ActionClass
    target_id: str
    idempotency_key: str
    has_rollback: bool = False
    has_approval: bool = False


DENIED_ACTIONS = {
    "remote_shell", "arbitrary_command", "disable_security",
    "delete_data", "wipe_node", "rotate_unknown_credentials",
    "change_firewall", "modify_dns", "reboot_host",
}
READ_ONLY_ACTIONS = frozenset({
    "inspect_status", "collect_diagnostics", "verify_backup_manifest",
    "run_health_check",
})
REVERSIBLE_ACTIONS = frozenset({"reload_service", "restart_service"})


def classify_health(result: dict, warning_latency_ms: int = 2500) -> Severity:
    if not result.get("healthy", False):
        return Severity.CRITICAL
    if result.get("latency_ms", 0) >= warning_latency_ms:
        return Severity.WARNING
    tls = result.get("tls") or {}
    days = tls.get("days_remaining")
    if days is not None and days <= 14:
        return Severity.WARNING
    return Severity.INFO


def authorize_proposal(proposal: ActionProposal) -> tuple[bool, str]:
    if proposal.action_type in DENIED_ACTIONS:
        return False, "action_type_denied_by_default"
    if not proposal.action_type or not proposal.target_id or not proposal.idempotency_key:
        return False, "missing_typed_action_identity"
    if proposal.action_class == ActionClass.READ_ONLY:
        if proposal.action_type not in READ_ONLY_ACTIONS:
            return False, "read_only_action_not_allowlisted"
        return True, "read_only_action_permitted"
    if proposal.action_class == ActionClass.DESTRUCTIVE:
        return False, "destructive_actions_not_supported"
    if proposal.action_type not in REVERSIBLE_ACTIONS:
        return False, "reversible_action_not_allowlisted"
    if not proposal.has_approval:
        return False, "explicit_approval_required"
    if not proposal.has_rollback:
        return False, "rollback_plan_required"
    return True, "reversible_action_approved_for_separate_executor"
