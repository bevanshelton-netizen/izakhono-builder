"""Explicit test-only adapter evidence; never register these implementations in production.

The fixtures exercise worker progression and acceptance control flow. Their
test_fixture marker distinguishes them from evidence produced by live adapters.
"""
from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Mapping
from adapter_catalog import CAPABILITY_TO_ADAPTER

def build_test_implementations() -> dict[str, Any]:
    def implementation(adapter_name: str):
        def run(payload: Mapping[str, Any]) -> Mapping[str, Any]:
            return {
                "evidence_id": f"test-{adapter_name}-{payload.get('operation_id', 'op')}",
                "observed_at": datetime.now(timezone.utc).isoformat(),
                "verified": True,
                "checks": ["test_fixture.adapter_contract"],
                "simulation": False,
                "test_fixture": True,
            }
        return run
    return {name: implementation(name) for name in set(CAPABILITY_TO_ADAPTER.values())}
