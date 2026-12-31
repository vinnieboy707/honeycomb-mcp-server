# PURPOSE: Test file that checks test memory write for honeycomb-mcp-server.
"""Tests for the memory_write MCP tool against a fake PostgREST RPC server.

No network. No real Supabase key. The fake implements the return contract of
public.memory_write: 'inserted', 'duplicate' or 'conflict'.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import urllib.error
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


class FakePostgrest:
    """In-memory public.memory_write RPC."""

    def __init__(self) -> None:
        self.rows = []
        self.calls = []
        self.fail_post = None

    def __call__(self, request, timeout=10.0):
        method = request.get_method()
        parsed = urllib.parse.urlparse(request.full_url)
        self.calls.append((method, parsed.path, request.data))

        if method != "POST" or parsed.path != "/rest/v1/rpc/memory_write":
            raise AssertionError("unexpected request {} {}".format(method, parsed.path))
        if self.fail_post is not None:
            raise self.fail_post

        payload = json.loads(request.data.decode("utf-8"))
        required = ("p_type", "p_topic", "p_text", "p_source", "p_read_at")
        missing = [name for name in required if not payload.get(name)]
        if missing:
            raise urllib.error.HTTPError(
                request.full_url, 400, "missing " + ",".join(missing), {}, None
            )
        if payload["p_type"] not in ("fact", "decision", "policy", "rule",
                                     "position", "lesson", "source_claim"):
            raise urllib.error.HTTPError(
                request.full_url, 400, "unknown type", {}, None
            )
        if any(row["topic"] == payload["p_topic"] and row["text"] == payload["p_text"]
               for row in self.rows):
            result = "duplicate"
        elif any(row["topic"] == payload["p_topic"] and row["text"] != payload["p_text"]
                 for row in self.rows):
            self.rows.append({
                "type": payload["p_type"],
                "topic": payload["p_topic"],
                "text": payload["p_text"],
                "source": payload["p_source"],
                "read_at": payload["p_read_at"],
                "status": "conflict",
            })
            result = "conflict"
        else:
            self.rows.append({
                "type": payload["p_type"],
                "topic": payload["p_topic"],
                "text": payload["p_text"],
                "source": payload["p_source"],
                "read_at": payload["p_read_at"],
                "status": "active",
            })
            result = "inserted"
        return FakeResponse(json.dumps(result).encode("utf-8"), 200)


class MemoryWriteToolTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.fake = FakePostgrest()
        patcher = mock.patch("honeycomb.memory.urllib.request.urlopen", self.fake)
        patcher.start()
        self.addCleanup(patcher.stop)
        env = mock.patch.dict(os.environ, {
            "SUPABASE_URL": FAKE_URL,
            "SUPABASE_ANON_KEY": FAKE_KEY,
        })
        env.start()
        self.addCleanup(env.stop)
        app = HoneycombApp(
            root=REPO_ROOT,
            vault_path=os.path.join(self.tmp.name, "vault_store.db"),
            host="127.0.0.1", port=0,
            rate_limit=1000, rate_window=60.0,
            log=lambda msg: None,
        )
        self.addCleanup(app.close)
        self.mcp = app.mcp

    @staticmethod
    def payload(result):
        return json.loads(result["content"][0]["text"])

    def test_memory_write_inserts_a_row_through_the_mcp_tool(self):
        fact = "Base chain id is 8453"
        source = "chain config"
        result = self.mcp.call_tool("memory_write", {"fact": fact, "source": source})

        self.assertFalse(result["isError"], result)
        payload = self.payload(result)
        self.assertTrue(payload["written"])
        self.assertEqual(payload["status"], "inserted")
        self.assertEqual(payload["result"], "inserted")
        self.assertEqual(payload["table"], "public.memory_records")
        self.assertEqual(payload["fact"], fact)
        self.assertEqual(payload["source"], source)
        self.assertEqual(len(self.fake.rows), 1)

        self.assertEqual(len(self.fake.calls), 1)
        method, path, body = self.fake.calls[0]
        self.assertEqual(method, "POST")
        self.assertEqual(path, "/rest/v1/rpc/memory_write")
        sent = json.loads(body.decode("utf-8"))
        self.assertEqual(set(sent), {
            "p_type", "p_topic", "p_text", "p_source", "p_read_at"
        })
        self.assertEqual(sent["p_type"], "fact")
        self.assertEqual(sent["p_topic"], fact)
        self.assertEqual(sent["p_text"], fact)
        self.assertEqual(sent["p_source"], source)
        self.assertTrue(sent["p_read_at"])
        self.assertNotIn(FAKE_KEY, json.dumps(payload))

    def test_new_fact_returns_inserted_and_duplicate_returns_duplicate(self):
        fact = "RPC duplicate contract fact"
        inserted = self.mcp.call_tool("memory_write", {"fact": fact, "source": "test"})
        self.assertFalse(inserted["isError"], inserted)
        inserted_payload = self.payload(inserted)
        self.assertEqual(inserted_payload["status"], "inserted")
        self.assertEqual(inserted_payload["result"], "inserted")

        duplicate = self.mcp.call_tool("memory_write", {"fact": fact, "source": "test again"})
        self.assertTrue(duplicate["isError"], duplicate)
        duplicate_payload = self.payload(duplicate)
        self.assertEqual(duplicate_payload["error_type"], "MemoryDuplicate")
        self.assertEqual(duplicate_payload["status"], "duplicate")
        self.assertEqual(duplicate_payload["result"], "duplicate")
        self.assertTrue(duplicate_payload["duplicate"])
        self.assertFalse(duplicate_payload["written"])

        self.assertEqual(len(self.fake.rows), 1)
        self.assertEqual([call[1] for call in self.fake.calls],
                         ["/rest/v1/rpc/memory_write", "/rest/v1/rpc/memory_write"])

    def test_duplicate_memory_write_is_refused_without_a_second_insert(self):
        fact = "duplicate fact"
        first = self.mcp.call_tool("memory_write", {"fact": fact, "source": "one"})
        self.assertFalse(first["isError"], first)
        second = self.mcp.call_tool("memory_write", {"fact": fact, "source": "two"})

        self.assertTrue(second["isError"])
        payload = self.payload(second)
        self.assertEqual(payload["error_type"], "MemoryDuplicate")
        self.assertTrue(payload["duplicate"])
        self.assertFalse(payload["written"])
        self.assertEqual(len(self.fake.rows), 1)
        self.assertEqual(len(self.fake.calls), 2)

    def test_a_duplicate_insert_race_is_refused_with_http_409(self):
        self.fake.fail_post = urllib.error.HTTPError(
            FAKE_URL, 409, "duplicate", {}, None
        )
        result = self.mcp.call_tool("memory_write", {"fact": "race fact", "source": "race"})
        self.assertTrue(result["isError"])
        self.assertEqual(self.payload(result)["error_type"], "MemoryDuplicate")
        self.assertEqual(self.fake.rows, [])

    def test_a_broken_insert_path_returns_an_error_not_success(self):
        self.fake.fail_post = urllib.error.HTTPError(
            FAKE_URL, 500, "insert failed", {}, None
        )
        result = self.mcp.call_tool("memory_write", {"fact": "broken fact", "source": "test"})
        self.assertTrue(result["isError"])
        payload = self.payload(result)
        self.assertEqual(payload["error_type"], "MemoryWriteError")
        self.assertNotIn("written", payload)

    def test_missing_supabase_config_is_an_error(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SUPABASE_URL", None)
            os.environ.pop("SUPABASE_ANON_KEY", None)
            result = self.mcp.call_tool("memory_write", {"fact": "x", "source": "y"})
        self.assertTrue(result["isError"])
        self.assertEqual(self.payload(result)["error_type"], "MemoryWriteError")
        self.assertEqual(self.fake.calls, [])

    def test_required_arguments_are_checked(self):
        result = self.mcp.call_tool("memory_write", {})
        self.assertTrue(result["isError"])
        self.assertEqual(self.payload(result)["error_type"], "invalid_arguments")
        self.assertEqual(self.fake.calls, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
