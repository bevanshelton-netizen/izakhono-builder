"""Explicit owner-runtime composition tests for SENTINEL/FORTRESS binding."""
import unittest

from service import ProvisionerService


class FakeFortressStore:
    def append(self, **kwargs):
        raise AssertionError("binding must not write audit events during construction")


class FakeProvisionerStore:
    def __init__(self):
        self.fortress_audit = FakeFortressStore()


class FakeSentinelRuntime:
    def __init__(self):
        self.bound = None

    def attach_fortress_audit_store(self, store, *, tenant_id, job_id, actor):
        self.bound = (store, tenant_id, job_id, actor)


class SentinelRuntimeCompositionTests(unittest.TestCase):
    def test_owner_runtime_explicitly_attaches_existing_provisioner_store(self):
        store = FakeProvisionerStore()
        runtime = FakeSentinelRuntime()
        ProvisionerService(
            store, object(),
            sentinel_runtime=runtime,
            sentinel_tenant_id="tenant-operations",
            sentinel_job_id="job-sentinel-operations",
            sentinel_actor="sentinel-runtime",
        )
        self.assertEqual(
            runtime.bound,
            (store, "tenant-operations", "job-sentinel-operations", "sentinel-runtime"),
        )

    def test_no_runtime_injection_leaves_sentinel_unattached(self):
        runtime = FakeSentinelRuntime()
        ProvisionerService(FakeProvisionerStore(), object())
        self.assertIsNone(runtime.bound)

    def test_runtime_injection_requires_explicit_owner_identity(self):
        runtime = FakeSentinelRuntime()
        with self.assertRaisesRegex(ValueError, "sentinel_runtime_identity_required"):
            ProvisionerService(FakeProvisionerStore(), object(), sentinel_runtime=runtime)
        self.assertIsNone(runtime.bound)

    def test_runtime_injection_requires_supported_attachment_contract(self):
        with self.assertRaisesRegex(TypeError, "sentinel_runtime_attachment_unavailable"):
            ProvisionerService(
                FakeProvisionerStore(), object(),
                sentinel_runtime=object(),
                sentinel_tenant_id="tenant-operations",
                sentinel_job_id="job-sentinel-operations",
            )


if __name__ == "__main__":
    unittest.main()
