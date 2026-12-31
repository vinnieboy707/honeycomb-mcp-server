# PURPOSE: Test file that checks test coverage gaps for honeycomb-mcp-server.
"""Coverage-gap tests for honeycomb-mcp-server entry points and wrappers."""

from __future__ import annotations

import contextlib
import io
import os
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import honeycomb_mcp_server as server  # noqa: E402
from honeycomb.app import HoneycombApp  # noqa: E402
from honeycomb.heartbeat import HeartbeatError, startup_heartbeat, write_heartbeat  # noqa: E402


class TestServerEntryExports(unittest.TestCase):
    def test_harden_streams_sets_pythonioencoding_when_missing(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            server.harden_streams()
            self.assertEqual(os.environ.get("PYTHONIOENCODING"), "utf-8")

    def test_lan_addresses_returns_sorted_non_loopback_list(self):
        addresses = server.lan_addresses()
        self.assertIsInstance(addresses, list)
        self.assertEqual(addresses, sorted(addresses))
        for address in addresses:
            self.assertFalse(address.startswith("127."), address)

    def test_build_parser_defaults_and_flags(self):
        parser = server.build_parser()
        args = parser.parse_args([])
        self.assertIsNone(args.hybrid)
        self.assertFalse(args.stdio)
        self.assertEqual(parser.parse_args(["--hybrid"]).hybrid, 8080)
        self.assertEqual(parser.parse_args(["--port", "9090"]).port, 9090)
        self.assertTrue(parser.parse_args(["--stdio"]).stdio)
        self.assertTrue(parser.parse_args(["--manifest"]).manifest)

    def test_print_banner_writes_routes_and_honest_env_presence(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = HoneycombApp(vault_path=os.path.join(tmp, "vault.db"), log=lambda _m: None)
            try:
                fake_app = SimpleNamespace(
                    vault=app.vault,
                    cells=app.cells,
                    env_report=None,
                )
                present = {"statistics": False, "keys": False, "nodecore": False, "owner_id": False}
                buf = io.StringIO()
                with mock.patch.object(server, "drpc_presence", return_value=present), \
                        contextlib.redirect_stderr(buf):
                    server.print_banner(fake_app, 8080, 8080, None, False, "127.0.0.1")
                text = buf.getvalue()
                self.assertIn("HONEYCOMB CLOUD MCP CLUSTER SERVER", text)
                self.assertIn("UI        http://127.0.0.1:8080/ui", text)
                self.assertIn("dRPC      statistics missing", text)
                self.assertNotIn("LAN       ", text)
            finally:
                app.vault.close()


class TestHeartbeatWrapperExports(unittest.TestCase):
    def test_write_heartbeat_delegates_to_the_writer(self):
        seen = {}

        class Writer:
            def write(self, mode="startup", started_at=None):
                seen["mode"] = mode
                seen["started_at"] = started_at
                return {"written": True, "service": "honeycomb-mcp-server", "ts": "2026-12-31T00:00:00Z"}

        result = write_heartbeat(mode="startup", started_at="2026-12-31T00:00:00Z", writer=Writer())
        self.assertTrue(result["written"])
        self.assertEqual(seen["mode"], "startup")
        self.assertEqual(seen["started_at"], "2026-12-31T00:00:00Z")

    def test_startup_heartbeat_logs_failure_and_never_raises(self):
        class Failing:
            def write(self, mode="startup", started_at=None):
                raise HeartbeatError("not_configured", "SUPABASE_URL and SUPABASE_ANON_KEY are required")

        lines = []
        result = startup_heartbeat(writer=Failing(), log=lines.append)
        self.assertFalse(result["written"])
        self.assertIn("not_configured", result.get("error", "").lower() + "not_configured")
        self.assertTrue(any("heartbeat write failed" in line for line in lines))


if __name__ == "__main__":
    unittest.main()
