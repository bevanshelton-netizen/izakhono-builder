import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import runtime_bootstrap


class FakeCursor:
    def execute(self, sql, params):
        pass
    def close(self):
        pass


class FakeConnection:
    def cursor(self):
        return FakeCursor()
    def commit(self):
        pass
    def rollback(self):
        pass


class RuntimeBootstrapTests(unittest.TestCase):
    def test_production_refuses_temporary_state_directory(self):
        with self.assertRaisesRegex(ValueError, "temporary_state_path"):
            runtime_bootstrap.validate_state_directory("/tmp/izakhono-sentinel-production")

    def test_state_directory_is_created_with_private_permissions(self):
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as root:
            path = Path(root) / "sentinel-state"
            result = runtime_bootstrap.validate_state_directory(path, production=True)
            self.assertTrue(result.is_dir())
            self.assertEqual(result.stat().st_mode & 0o777, 0o700)

    def test_owner_runtime_injects_connection_and_credential_store(self):
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as root:
            path = Path(root) / "sentinel-state"
            result = runtime_bootstrap.initialize_owned_runtime(
                database_connection=FakeConnection(),
                tenant_id="izakhono-owner",
                state_directory=path,
            )
            self.assertTrue(result["data_store_attached"])
            self.assertTrue(runtime_bootstrap.sentinel.DATA_STORE["store"])
            self.assertEqual(runtime_bootstrap.sentinel.STATE_PATH, path)
            self.assertTrue((path / "security").is_dir())

    def test_production_runtime_requires_owner_database_attachment(self):
        old_store = runtime_bootstrap.sentinel.DATA_STORE["store"]
        runtime_bootstrap.sentinel.DATA_STORE["store"] = None
        try:
            with self.assertRaisesRegex(RuntimeError, "database_not_attached"):
                runtime_bootstrap.sentinel.validate_production_runtime()
        finally:
            runtime_bootstrap.sentinel.DATA_STORE["store"] = old_store

    def test_relative_path_and_symlink_are_rejected(self):
        with self.assertRaises(ValueError):
            runtime_bootstrap.validate_state_directory("relative/path")
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as root:
            target = Path(root) / "target"
            target.mkdir()
            link = Path(root) / "link"
            link.symlink_to(target)
            with self.assertRaises(ValueError):
                runtime_bootstrap.validate_state_directory(link)


if __name__ == "__main__":
    unittest.main()
