#!/usr/bin/env python3
"""Deterministic end-to-end Provisioner service and acceptance smoke tests."""
from __future__ import annotations

from adapter_catalog import CAPABILITY_TO_ADAPTER
from test_adapter_fixtures import build_verified_test_adapters
from job_queue import JobQueue
from job_store import MemoryJobStore
from service import CreateJobRequest, ProvisionerService, ServiceError
from state_machine import State


def registry():
    return {
        "adapters": {key: {"owned": value} for key, value in CAPABILITY_TO_ADAPTER.items()},
        "bindings": {
            name: {"operation": "smoke"}
            for name in {
                "tenant", "domain", "dns", "site", "tls", "mail", "crm_whatsapp"
            }
        },
    }


def main() -> None:
    store = MemoryJobStore()
    queue = JobQueue(store)
    service = ProvisionerService(store, queue, build_verified_test_adapters(), registry())
    request = CreateJobRequest(
        "tenant-smoke", "order-001",
        {"payment_id": "pay-1", "amount": 548, "currency": "ZAR", "verified": True},
    )
    first = service.create_job(request)
    duplicate = service.create_job(request)
    assert first["created"] is True and duplicate["created"] is False
    assert first["job_id"] == duplicate["job_id"]

    try:
        service.create_job(CreateJobRequest(
            "tenant-smoke", "order-002",
            {"payment_id": "pay-2", "amount": 1, "currency": "ZAR",
             "verified": True, "token": "nope"},
        ))
    except ServiceError as exc:
        assert exc.code == "SECRET_FIELD_REJECTED"
    else:
        raise AssertionError("secret field accepted")

    while store.get(first["job_id"]).state not in {
        State.HANDOVER_READY.value, State.BLOCKED.value
    }:
        service.worker_once()
    assert store.get(first["job_id"]).state == State.HANDOVER_READY.value
    handover = service.handover(first["job_id"])
    assert handover["status"] == "HANDOVER_READY"

    failed_store = MemoryJobStore()
    failed_queue = JobQueue(failed_store)
    failing = ProvisionerService(
        failed_store, failed_queue, build_verified_test_adapters(), registry()
    )
    created = failing.create_job(CreateJobRequest(
        "tenant-fail", "order-003",
        {"payment_id": "pay-3", "amount": 100, "currency": "ZAR", "verified": True},
    ))
    while failed_store.get(created["job_id"]).state != State.INTEGRATIONS_READY.value:
        failing.worker_once()

    # Simulate an incomplete evidence record at the acceptance boundary.
    failed_job = failed_store.get(created["job_id"])
    failed_job.evidence.pop(State.SITE_READY.value, None)
    failed_store.save(failed_job)
    # First advance through the acceptance adapter, then let the independent
    # acceptance engine reject the deliberately incomplete evidence record.
    failing.worker_once()
    result = failing.worker_once()
    assert result["state"] == State.BLOCKED.value
    try:
        failing.handover(created["job_id"])
    except ServiceError as exc:
        assert exc.code == "HANDOVER_NOT_READY"
    else:
        raise AssertionError("failed acceptance reached handover")

    print("PROVISIONER_E2E_SMOKE: PASS")


if __name__ == "__main__":
    main()
