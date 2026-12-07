#!/usr/bin/env python3
"""Deterministic end-to-end Provisioner service smoke tests."""
from __future__ import annotations

from adapter_catalog import CAPABILITY_TO_ADAPTER
from test_fixtures import build_test_implementations
from job_queue import JobQueue
from job_store import MemoryJobStore
from service import CreateJobRequest, ProvisionerService, ServiceError
from worker_runtime import STATE_CAPABILITY

def main() -> None:
    store = MemoryJobStore()
    queue = JobQueue(store)
    registry = {
        "adapters": {key: {"owned": value} for key, value in CAPABILITY_TO_ADAPTER.items()},
        "bindings": {name: {"operation": "smoke"} for name in set(STATE_CAPABILITY.values())},
    }
    service = ProvisionerService(store, queue, build_test_implementations(), registry)
    request = CreateJobRequest(
        "tenant-smoke",
        "order-001",
        {"payment_id": "pay-1", "amount": 548, "currency": "ZAR", "verified": True},
    )
    first = service.create_job(request)
    duplicate = service.create_job(request)
    assert first["created"] is True and duplicate["created"] is False
    assert first["job_id"] == duplicate["job_id"]

    try:
        service.create_job(CreateJobRequest(
            "tenant-smoke",
            "order-002",
            {"payment_id": "pay-2", "amount": 1, "currency": "ZAR", "verified": True, "token": "nope"},
        ))
    except ServiceError as exc:
        assert exc.code == "SECRET_FIELD_REJECTED"
    else:
        raise AssertionError("secret field accepted")

    for _ in range(10):
        service.worker_once()
    assert store.get(first["job_id"]).state == "HANDOVER_READY"
    handover = service.handover(first["job_id"])
    assert handover["status"] == "HANDOVER_READY"
    assert any(event.event_type == "HANDOVER_COMPLETED" for event in store.events)
    print("PROVISIONER_E2E_SMOKE: PASS")

if __name__ == "__main__":
    main()
