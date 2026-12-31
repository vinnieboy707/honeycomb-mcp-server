# PURPOSE: Test file that checks test heartbeat for honeycomb-mcp-server.
"""Test for the startup heartbeat through the heartbeat_write RPC."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import urllib.parse
from unittest import mock

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import honeycomb_mcp_server  # noqa: E402
from honeycomb import VERSION  # noqa: E402

FAKE_URL = "https://fake-project.supabase.co"
FAKE_KEY = "fake-anon-key-not-a-real-secret"


class FakeResponse:
    def __init__(self, body: bytes, status: int = 200) -> None:
        self.body = body
        self.status = status

    def read(self) -> bytes:
        return self.body

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_exc) -> bool:
        return False


class FakeRpc:
    def __init__(self) -> None:
        self.calls = []
        self.sent = None
        self.timeout = None

    def __call__(self, request, timeout=10.0):
        method = request.get_method()
        parsed = urllib.parse.urlparse(request.full_url)
        self.calls.append((method, parsed.path))
        if method != "POST" or parsed.path != "/rest/v1/rpc/heartbeat_write":
            raise AssertionError("heartbeat RPC call path broke: {} {}".format(method, parsed.path))
        self.timeout = timeout
        self.sent = json.loads(request.data.decode("utf-8"))
        return FakeResponse(json.dumps("ok").encode("utf-8"), 200)


class StartupHeartbeatTestCase(unittest.TestCase):
    def test_server_startup_writes_heartbeat_rpc(self):
        fake = FakeRpc()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        empty_env_report = {
            "loaded": None,
            "path": None,
            "candidates": [],
            "keys_set": [],
            "keys_kept": [],
            "warnings": [],
            "errors": [],
        }
        with mock.patch("urllib.request.urlopen", fake), \
             mock.patch.dict(os.environ, {
                 "SUPABASE_URL": FAKE_URL,
                 "SUPABASE_ANON_KEY": FAKE_KEY,
             }), \
             mock.patch("honeycomb_mcp_server.load_env_file",
                        return_value=empty_env_report), \
             mock.patch("honeycomb_mcp_server.serve_stdio", return_value=0):
            code = honeycomb_mcp_server.main([
                "--stdio", "--vault", os.path.join(tmp.name, "vault_store.db"),
            ])

        self.assertEqual(code, 0)
        self.assertEqual(len(fake.calls), 1, "startup skipped the heartbeat RPC")
        self.assertEqual(fake.calls[0], ("POST", "/rest/v1/rpc/heartbeat_write"))
        self.assertEqual(fake.timeout, 10.0)
        self.assertEqual(fake.sent["p_service"], "honeycomb-mcp-server")
        self.assertEqual(fake.sent["p_mode"], "stdio")
        self.assertEqual(fake.sent["p_version"], VERSION)
        self.assertRegex(fake.sent["p_ts"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
        self.assertEqual(fake.sent["p_detail"], {})
        self.assertNotIn(FAKE_KEY, json.dumps(fake.sent))


if __name__ == "__main__":
    unittest.main(verbosity=2)
