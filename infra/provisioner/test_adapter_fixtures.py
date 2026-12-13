"""Explicit test-only adapter evidence for deterministic Provisioner software tests.

Never register these fixtures as production providers. They do not perform
DNS, hosting, mail, payment, CRM, WhatsApp or other external side effects.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping

from adapter_catalog import CAPABILITY_TO_ADAPTER


def build_verified_test_adapters() -> dict[str, Any]:
    def run(payload: Mapping[str, Any]) -> Mapping[str, Any]:
        capability = str(payload.get("capability", "unknown"))
        operation_id = str(payload.get("operation_id", "unknown"))
        return {
            "evidence_id": f"test-fixture-{operation_id}",
            "observed_at": datetime.now(timezone.utc).isoformat(),
            "verified": True,
            "checks": [f"test-fixture.{capability}", "test-fixture.execution-contract"],
        }

    return {name: run for name in set(CAPABILITY_TO_ADAPTER.values())}
