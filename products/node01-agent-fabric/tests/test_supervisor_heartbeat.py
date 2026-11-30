from __future__ import annotations

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

from node01.supervisor_heartbeat import send_heartbeat


class HeartbeatHandler(BaseHTTPRequestHandler):
    received = None
    expected_token = "unit-test-token"

    def do_POST(self):
        if self.headers.get("Authorization") != f"Bearer {self.expected_token}":
            self.send_response(401)
            self.end_headers()
            return
        HeartbeatHandler.received = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        body = json.dumps({
            "ok": True,
            "accepted": True,
            "node_id": HeartbeatHandler.received["node_id"],
            "last_heartbeat": "2026-11-30T00:00:00.000Z",
        }).encode()
        self.send_response(202)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        return


class SupervisorHeartbeatTests(unittest.TestCase):
    def setUp(self):
        HeartbeatHandler.received = None
        self.server = HTTPServer(("127.0.0.1", 0), HeartbeatHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def test_sends_authenticated_software_node_heartbeat(self):
        result = send_heartbeat(self.base_url, "unit-test-token", node_id="node01")
        self.assertTrue(result["accepted"])
        self.assertEqual(HeartbeatHandler.received["node_type"], "software")
        self.assertEqual(HeartbeatHandler.received["status"], "healthy")
        self.assertIn("chief-supervisor", HeartbeatHandler.received["roles"])
        self.assertFalse(HeartbeatHandler.received["capabilities"]["physical_hardware_registration"])

    def test_requires_token(self):
        with self.assertRaisesRegex(ValueError, "TOKEN is required"):
            send_heartbeat(self.base_url, "", node_id="node01")

    def test_rejects_invalid_node_id(self):
        with self.assertRaisesRegex(ValueError, "stable software-node"):
            send_heartbeat(self.base_url, "unit-test-token", node_id="../host")

    def test_requires_http_url(self):
        with self.assertRaisesRegex(ValueError, "http:// or https://"):
            send_heartbeat("not-a-url", "unit-test-token", node_id="node01")


if __name__ == "__main__":
    unittest.main()
