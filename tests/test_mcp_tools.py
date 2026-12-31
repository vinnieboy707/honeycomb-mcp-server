# PURPOSE: Test file that checks test mcp tools for honeycomb-mcp-server.
"""MCP tool contract tests: every advertised tool answers, every argument is
checked, a failure is not an empty result, and no tool prints a credential.

The rule these tests enforce, from honeycomb/AGENTS.md and the repo README:

    every tool it advertises has a real handler; every handler validates its
    input; a failed call returns an error the caller can tell apart from an
    empty result; no tool prints a secret.

Standard library unittest only.
"""

from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from honeycomb.app import HoneycombApp                 # noqa: E402
from honeycomb.mcp import TOOLS, McpError, check_arguments  # noqa: E402
from honeycomb.router import SUPPORTED                 # noqa: E402

DRPC_ENV = ("DRPC_STATISTICS_TOKEN", "DRPC_KEYS_TOKEN",
            "DRPC_NODECORE_TOKEN", "DRPC_NODECORE_OWNER_ID")
SUPABASE_ENV = ("SUPABASE_URL", "SUPABASE_ANON_KEY")

SENTINEL = "sentinel-token-value-0123456789"


class McpToolTestCase(unittest.TestCase):
    def setUp(self) -> None:
        # A missing credential must not reach the network in a test, and the
        # result must not depend on the machine that runs the suite.
        for name in DRPC_ENV + SUPABASE_ENV:
            if name in os.environ:
                self.addCleanup(os.environ.__setitem__, name, os.environ[name])
                del os.environ[name]
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        app = HoneycombApp(
            root=REPO_ROOT,
            vault_path=os.path.join(self.tmp.name, "vault_store.db"),
            host="127.0.0.1", port=0,
            rate_limit=1000, rate_window=60.0,
            log=lambda msg: None,
        )
        self.addCleanup(app.close)
        self.app = app
        self.mcp = app.mcp

    def call(self, name, arguments=None):
        return self.mcp.call_tool(name, {} if arguments is None else arguments)

    @staticmethod
    def text(result):
        return result["content"][0]["text"]

    def payload(self, result):
        return json.loads(self.text(result))

    def minimal_arguments(self):
        """One valid call per advertised tool, with no network and no git pull."""
        work = os.path.join(self.tmp.name, "work")
        os.makedirs(work, exist_ok=True)
        with open(os.path.join(work, "one.py"), "w", encoding="utf-8") as handle:
            handle.write("x = 1\n")
        return {
            "honeycomb_status": {},
            "scan_directory": {"path": work},
            "audit_code": {"path": work},
            "perform_system_update": {"path": work, "fetch": False},
            "list_honeycomb_cells": {},
            "register_honeycomb_cell": {"name": "CELL CONTRACT-TEST"},
            "remove_honeycomb_cell": {"name": "CELL CONTRACT-TEST"},
            "vault_store": {"key": "contract", "value": "test"},
            "vault_recall": {"key": "contract"},
            "plan_steps_ahead": {"goal": "contract test"},
            "geodesic_calculator": {"mode": "wgs84", "lat1": 0.0, "lon1": 0.0,
                                    "lat2": 0.0, "lon2": 1.0},
            "execute_prompt": {"prompt": "status"},
            "chat_history": {"limit": 5},
            "drpc_status": {},
            "drpc_statistics": {"range": "day"},
            "drpc_keys": {},
            "drpc_nodecore": {"action": "keys", "owner_id": "owner-for-test"},
            "drpc_overview": {"range": "day"},
            "drpc_prometheus": {},
            "honeycomb_env": {},
            "memory_write": {"fact": "contract test fact", "source": "contract test"},
            "memory_search": {"query": "contract test", "limit": 5},
            "memory_conflicts": {},
        }


class TestEveryToolHasAHandler(McpToolTestCase):
    def test_advertised_names_are_unique(self):
        names = [tool["name"] for tool in TOOLS]
        self.assertEqual(len(names), len(set(names)), "a tool name is advertised twice")

    def test_every_advertised_tool_answers(self):
        arguments = self.minimal_arguments()
        self.assertEqual(set(arguments), {tool["name"] for tool in TOOLS},
                         "a tool has no test call here, or a call names no tool")
        for name in sorted(arguments):
            with self.subTest(tool=name):
                result = self.call(name, arguments[name])
                self.assertIn("content", result)
                self.assertEqual(result["content"][0]["type"], "text")
                # It must answer as JSON, not with a traceback string.
                json.loads(self.text(result))

    def test_an_unknown_tool_is_json_rpc_error_32602(self):
        with self.assertRaises(McpError) as caught:
            self.call("no_such_tool", {})
        self.assertEqual(caught.exception.code, -32602)


class TestInputValidation(McpToolTestCase):
    def test_every_required_argument_is_checked(self):
        for tool in TOOLS:
            required = (tool.get("inputSchema") or {}).get("required") or []
            if not required:
                continue
            with self.subTest(tool=tool["name"]):
                result = self.call(tool["name"], {})
                self.assertTrue(result["isError"])
                self.assertEqual(self.payload(result)["error_type"], "invalid_arguments")
                self.assertIn(required[0], self.text(result))

    def test_a_wrong_type_is_refused(self):
        cases = (
            ("scan_directory", {"path": 123}),
            ("audit_code", {"max_files": "many"}),
            ("register_honeycomb_cell", {"name": ["CELL X"]}),
            ("vault_store", {"key": "k", "value": 7}),
            ("chat_history", {"limit": 1.5}),
        )
        for name, arguments in cases:
            with self.subTest(tool=name):
                result = self.call(name, arguments)
                self.assertTrue(result["isError"])
                self.assertIn("must be", self.text(result))
                self.assertEqual(self.payload(result)["error_type"], "invalid_arguments")

    def test_an_enum_is_enforced(self):
        result = self.call("drpc_statistics", {"range": "year"})
        self.assertTrue(result["isError"])
        self.assertIn("hour, day, week, month", self.text(result))
        result = self.call("drpc_nodecore", {"action": "destroy"})
        self.assertTrue(result["isError"])
        self.assertIn("must be one of", self.text(result))

    def test_a_below_minimum_count_is_refused(self):
        result = self.call("scan_directory", {"path": self.tmp.name, "max_files": 0})
        self.assertTrue(result["isError"])
        self.assertIn(">= 1", self.text(result))
        result = self.call("chat_history", {"limit": 0})
        self.assertTrue(result["isError"])
        self.assertIn(">= 1", self.text(result))

    def test_a_null_required_argument_is_missing(self):
        self.assertEqual(check_arguments(
            {"inputSchema": {"required": ["prompt"], "properties": {"prompt": {"type": "string"}}}},
            {"prompt": None}), ["missing required argument 'prompt'"])
        self.assertEqual(check_arguments(
            {"inputSchema": {"required": ["prompt"], "properties": {"prompt": {"type": "string"}}}},
            {"prompt": "   "}), ["missing required argument 'prompt'"])


class TestErrorIsNotAnEmptyResult(McpToolTestCase):
    def test_a_missing_vault_key_is_an_error_and_a_list_is_not(self):
        missing = self.call("vault_recall", {"key": "absent-key"})
        self.assertTrue(missing["isError"])
        self.assertFalse(self.payload(missing)["found"])
        listing = self.call("vault_recall", {})
        self.assertFalse(listing["isError"])
        self.assertIn("keys", self.payload(listing))

    def test_an_empty_scan_is_not_an_error(self):
        empty = os.path.join(self.tmp.name, "empty")
        os.makedirs(empty)
        result = self.call("scan_directory", {"path": empty})
        self.assertFalse(result["isError"])
        self.assertEqual(self.payload(result)["files"], 0)

    def test_a_missing_directory_is_an_error(self):
        result = self.call("scan_directory", {"path": os.path.join(self.tmp.name, "nope")})
        self.assertTrue(result["isError"])
        self.assertEqual(self.payload(result)["error_type"], "ScanError")

    def test_a_refused_update_is_an_error(self):
        result = self.call("perform_system_update", {"path": self.tmp.name, "fetch": False})
        self.assertTrue(result["isError"])
        self.assertIn("not a git checkout", self.text(result))

    def test_a_missing_credential_is_an_error_not_an_empty_answer(self):
        result = self.call("drpc_statistics", {"range": "day"})
        self.assertTrue(result["isError"])
        self.assertEqual(self.payload(result)["error_type"], "DrpcConfigError")
        self.assertIn("NOT CONFIGURED", self.text(result))


class TestNoToolPrintsASecret(McpToolTestCase):
    def test_presence_tools_report_booleans_only(self):
        for name in DRPC_ENV:
            os.environ[name] = SENTINEL
            self.addCleanup(os.environ.pop, name, None)
        for tool in ("drpc_status", "honeycomb_env"):
            with self.subTest(tool=tool):
                result = self.call(tool, {})
                self.assertNotIn(SENTINEL, self.text(result))
                self.assertNotIn("0123456789", self.text(result))
                self.assertIn("true", self.text(result).lower())

    def test_a_missing_credential_error_names_the_variable_only(self):
        result = self.call("drpc_keys", {})
        self.assertTrue(result["isError"])
        self.assertIn("DRPC_KEYS_TOKEN", self.text(result))
        self.assertNotIn(SENTINEL, self.text(result))


class TestDocsMatchTheCode(unittest.TestCase):
    """A count in the docs that the code does not have is a broken promise."""

    def test_components_row_lists_the_real_tool_count(self):
        path = os.path.join(REPO_ROOT, "docs", "COMPONENTS.md")
        with open(path, "r", encoding="utf-8") as handle:
            text = handle.read()
        row = next(line for line in text.splitlines() if line.startswith("| C-015 "))
        match = re.search(r"(\d+) tools listed", row)
        self.assertIsNotNone(match, row)
        self.assertEqual(int(match.group(1)), len(TOOLS), row)

    def test_components_row_lists_the_real_intent_count(self):
        path = os.path.join(REPO_ROOT, "docs", "COMPONENTS.md")
        with open(path, "r", encoding="utf-8") as handle:
            text = handle.read()
        row = next(line for line in text.splitlines() if line.startswith("| C-016 "))
        match = re.search(r"(\d+) intents", row)
        self.assertIsNotNone(match, row)
        self.assertEqual(int(match.group(1)), len(SUPPORTED), row)

    def test_readme_names_the_real_tool_count(self):
        path = os.path.join(REPO_ROOT, "README.md")
        with open(path, "r", encoding="utf-8") as handle:
            text = handle.read()
        for match in re.finditer(r"(\d+) tools", text):
            self.assertEqual(int(match.group(1)), len(TOOLS),
                             "README claims {} tools".format(match.group(1)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
