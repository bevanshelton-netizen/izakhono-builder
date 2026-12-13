#!/usr/bin/env python3
"""Deterministic end-to-end Provisioner contract smoke tests."""
from __future__ import annotations

from adapter_catalog import CAPABILITY_TO_ADAPTER, build_catalog
from job_queue import JobQueue
from job_store import MemoryJobStore
from service import CreateJobRequest, ProvisionerService, ServiceError
from state_machine import State


def main() -> None:
    store = MemoryJobStore()
    queue = JobQueue(store)
    registry = {
        "adapters": {key: {"owned": value} for key, value in CAPABILITY_TO_ADAPTER.items()},
        "bindings": {
            name: {"operation": "smoke"}
            for name in {"tenant", "domain", "dns", "site", "tls", "mail", "crm_whatsapp", "acceptance"}
        },
    }
    catalog = build_catalog()
    # Explicit test fixture evidence; production adapters remain simulated.
    def fixture(implementation):
        def run(payload):
            evidence = dict(implementation(payload))
            evidence["simulation"] = False
            evidence["test_fixture"] = True
            return evidence
        return run
    implementations = {name: fixture(adapter) for name, adapter in catalog.items()}
    service = ProvisionerService(store, queue, implementations, registry)
    request = CreateJobRequest(
        "tenant-smoke",
        "order-001",
        {"payment_id": "pay-1", "amount": 548, "currency": "ZAR", "verified": True},
    )
    first = service.create_job(request)
    duplicate = service.create_job(request)
    assert first["created"] is True and duplicate["created"] is False

    try:
        service.create_job(
            CreateJobRequest(
                "tenant-smoke",
                "order-002",
                {
                    "payment_id": "pay-2",
                    "amount": 1,
                    "currency": "ZAR",
                    "verified": True,
                    "token": "nope",
                },
            )
        )
    except ServiceError as exc:
        assert exc.code == "SECRET_FIELD_REJECTED"
    else:
        raise AssertionError("secret field accepted")

    try:
        service.handover(first["job_id"])
    except ServiceError as exc:
        assert exc.code == "HANDOVER_NOT_READY"
    else:
        raise AssertionError("premature handover accepted")

    for _ in range(12):
        current = store.get(first["job_id"])
        if current.state in {State.HANDOVER_READY.value, State.BLOCKED.value}:
            break
        service.worker_once()

    job = store.get(first["job_id"])
    assert job.state == State.HANDOVER_READY.value, (job.state, job.evidence.keys())
    handover = service.handover(first["job_id"])
    assert handover["status"] == "HANDOVER_READY"
    assert any(event.event_type == "HANDOVER_COMPLETED" for event in store.events)
    print("PROVISIONER_E2E_SMOKE: PASS")


if __name__ == "__main__":
    main()
