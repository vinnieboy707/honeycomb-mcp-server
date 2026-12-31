# PURPOSE: Test file that checks test memory search for honeycomb-mcp-server.
"""Test for the memory_search MCP tool against a fake PostgREST RPC."""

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

from honeycomb.app import HoneycombApp  # noqa: E402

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
        self.rows = [
            {
                "id": 1,
                "type": "fact",
                "topic": "Base chain",
                "text": "Base chain id is 8453",
                "source": "chain config",
                "read_at": "2026-12-16T00:00:00Z",
                "status": "active",
                "confidence": None,
                "owner_piece": None,
                "links": [],
                "created_at": "2026-12-16T00:00:00Z",
            },
            {
                "id": 2,
                "type": "fact",
                "topic": "Base gas",
                "text": "Base gas token is ETH",
                "source": "chain config",
                "read_at": "2026-12-16T00:01:00Z",
                "status": "active",
                "confidence": None,
                "owner_piece": None,
                "links": [],
                "created_at": "2026-12-16T00:01:00Z",
            },
        ]

    def __call__(self, request, timeout=10.0):
        method = request.get_method()
        parsed = urllib.parse.urlparse(request.full_url)
        self.calls.append((method, parsed.path, request.data))
        if method != "POST" or parsed.path != "/rest/v1/rpc/memory_search":
            raise AssertionError("RPC call path broke: {} {}".format(method, parsed.path))
        payload = json.loads(request.data.decode("utf-8"))
        self.sent = payload
        query = payload["p_query"].lower()
        limit = int(payload["p_limit"])
        matches = [row for row in self.rows
                   if query in row["text"].lower() or query in row["topic"].lower()]
        return FakeResponse(json.dumps(matches[:limit]).encode("utf-8"), 200)


class MemorySearchToolTestCase(unittest.TestCase):
    def test_memory_search_calls_rpc_and_returns_plain_text_rows(self):
        fake = FakeRpc()
        with mock.patch("honeycomb.memory.urllib.request.urlopen", fake):
            with mock.patch.dict(os.environ, {
                "SUPABASE_URL": FAKE_URL,
                "SUPABASE_ANON_KEY": FAKE_KEY,
            }):
                tmp = tempfile.TemporaryDirectory()
                self.addCleanup(tmp.cleanup)
                app = HoneycombApp(
                    root=REPO_ROOT,
                    vault_path=os.path.join(tmp.name, "vault_store.db"),
                    host="127.0.0.1", port=0,
                    rate_limit=1000, rate_window=60.0,
                    log=lambda msg: None,
                )
                self.addCleanup(app.close)
                result = app.mcp.call_tool("memory_search",
                                           {"query": "Base", "limit": 2})

        self.assertFalse(result["isError"], result)
        payload = json.loads(result["content"][0]["text"])
        self.assertEqual(payload["query"], "Base")
        self.assertEqual(payload["limit"], 2)
        self.assertEqual(payload["count"], 2)
        self.assertIn("Base chain id is 8453", payload["text"])
        self.assertIn("Base gas token is ETH", payload["text"])
        self.assertIn("chain config", payload["text"])
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual(fake.calls[0][0], "POST")
        self.assertEqual(fake.calls[0][1], "/rest/v1/rpc/memory_search")
        self.assertEqual(fake.sent, {"p_query": "Base", "p_limit": 2})
        self.assertNotIn(FAKE_KEY, result["content"][0]["text"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
