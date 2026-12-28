#!/usr/bin/env python3
import base64
import importlib.util
import os
import pathlib
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parent
os.environ.setdefault("IZAKHONO_MEDIA_FABRIC_INTERNAL_KEY", "worker-test-key")
spec = importlib.util.spec_from_file_location("media_worker", ROOT / "worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class ImageWorkerTests(unittest.TestCase):
    def test_image_capability_requires_key_and_healthy_runtime(self):
        with patch.object(worker, "IMAGE_KEY", "image-secret"), patch.object(worker, "local_health", return_value=True):
            self.assertIn("image", worker.capabilities())
        with patch.object(worker, "IMAGE_KEY", ""), patch.object(worker, "local_health", return_value=True):
            self.assertNotIn("image", worker.capabilities())
        with patch.object(worker, "IMAGE_KEY", "image-secret"), patch.object(worker, "local_health", return_value=False):
            self.assertNotIn("image", worker.capabilities())

    def test_execute_image_uploads_owned_character_concept(self):
        image_bytes = b"\x89PNG\r\n\x1a\n" + b"owned-image"
        data_url = "data:image/png;base64," + base64.b64encode(image_bytes).decode()
        with patch.object(worker, "IMAGE_KEY", "image-secret"), \
             patch.object(worker, "local_health", return_value=True), \
             patch.object(worker, "request_json", return_value={
                 "ok": True, "backend": "comfyui-local",
                 "outputs": [{"data_url": data_url, "mime": "image/png", "label": "Character concept"}],
             }) as request, \
             patch.object(worker, "upload_artifact", return_value={"id": "artifact-1", "sha256": "a" * 64}) as upload:
            result = worker.execute_image({
                "schema": "izakhono.image.scene.v1",
                "prompt": "Original cartoon comedian Pip Freedman",
            }, "job-1")
        self.assertEqual(result["backend"], "comfyui-local")
        self.assertEqual(result["image"]["mime"], "image/png")
        self.assertEqual(upload.call_args.args[0], "job-1")
        self.assertEqual(upload.call_args.args[2], "image/png")
        self.assertEqual(upload.call_args.args[3], image_bytes)
        self.assertEqual(request.call_args.args[0], worker.IMAGE_URL + "/api/v1/generate")
        self.assertEqual(request.call_args.args[1]["mode"], "character_concept")

    def test_rejects_invalid_image_scene(self):
        with self.assertRaisesRegex(ValueError, "invalid_image_scene_schema"):
            worker.execute_image({"schema": "wrong", "prompt": "x"}, "job-2")

if __name__ == "__main__":
    unittest.main()
