"""Tests for the memory_write MCP tool against a fake PostgREST server.

No network. No real Supabase key. The fake enforces the required columns and
unique text/topic constraints of public.memory_records.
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
    """In-memory PostgREST table for public.memory_records."""

    def __init__(self) -> None:
        self.rows = []
        self.calls = []
        self.fail_post = None

    def __call__(self, request, timeout=10.0):
        method = request.get_method()
        parsed = urllib.parse.urlparse(request.full_url)
        query = urllib.parse.parse_qs(parsed.query)
        self.calls.append((method, parsed.path, query, request.data))

        if method == "GET":
            fact = (query.get("text") or [""])[0]
            if fact.startswith("eq."):
                fact = fact[3:]
            matches = [row for row in self.rows if row.get("text") == fact]
            matches.sort(key=lambda row: row.get("id", 0))
            limit = int((query.get("limit") or ["100"])[0])
            return FakeResponse(json.dumps(matches[:limit]).encode("utf-8"), 200)

        if method == "POST":
            if self.fail_post is not None:
                raise self.fail_post
            payload = json.loads(request.data.decode("utf-8"))
            required = ("type", "topic", "text", "source", "read_at")
            missing = [name for name in required if not payload.get(name)]
            if missing:
                raise urllib.error.HTTPError(
                    request.full_url, 400, "missing " + ",".join(missing), {}, None
                )
            if any(row.get("text") == payload.get("text")
                   or row.get("topic") == payload.get("topic") for row in self.rows):
                raise urllib.error.HTTPError(
                    request.full_url, 409, "duplicate", {}, None
                )
            row = dict(payload)
            row["id"] = len(self.rows) + 1
            self.rows.append(row)
            return FakeResponse(json.dumps([row]).encode("utf-8"), 201)

        raise AssertionError("unexpected method " + method)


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
        self.assertEqual(payload["table"], "public.memory_records")
        self.assertEqual(payload["row"]["text"], fact)
        self.assertEqual(payload["row"]["source"], source)
        self.assertEqual(payload["row"]["type"], "fact")
        self.assertEqual(payload["row"]["topic"], fact)
        self.assertEqual(payload["row"]["status"], "active")
        self.assertTrue(payload["row"]["read_at"])
        self.assertEqual(len(self.fake.rows), 1)

        posts = [call for call in self.fake.calls if call[0] == "POST"]
        self.assertEqual(len(posts), 1)
        method, path, _query, body = posts[0]
        self.assertEqual(path, "/rest/v1/memory_records")
        sent = json.loads(body.decode("utf-8"))
        for column in ("type", "topic", "text", "source", "read_at"):
            self.assertIn(column, sent)
        self.assertEqual(sent["text"], fact)
        self.assertEqual(sent["source"], source)
        self.assertNotIn(FAKE_KEY, json.dumps(payload))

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
        posts = [call for call in self.fake.calls if call[0] == "POST"]
        self.assertEqual(len(posts), 1)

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
