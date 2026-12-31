# PURPOSE: Test file that checks test drpc for honeycomb-mcp-server.
"""Tests for the three dRPC clients. Standard library unittest only.

A local stub server stands in for drpc.org, so no real token and no real
network call is used here:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from honeycomb.app import HoneycombApp                      # noqa: E402
from honeycomb.drpc import (                                # noqa: E402
    ENV_KEYS,
    ENV_NODECORE,
    ENV_OWNER,
    ENV_STATISTICS,
    DrpcConfigError,
    DrpcError,
    KeysClient,
    NodeCoreClient,
    StatisticsClient,
    configuration,
    mask_secret,
    redact_tree,
    overview,
    presence,
)
from honeycomb.router import parse_intent                   # noqa: E402

STATS_BODY = {
    "balance": 12.5,
    "data": [
        {"client_key": "k_alpha_123456789", "request_count": 10, "cu": 2.5,
         "network": "ethereum", "connection": "http", "provider_id": "p1",
         "method": "eth_call"},
        {"client_key": "k_alpha_123456789", "request_count": 5, "cu": 1.25,
         "network": "base", "connection": "http", "provider_id": "p2",
         "method": "eth_getBalance"},
        {"client_key": "k_beta_987654321", "request_count": 2, "cu": 0.5,
         "network": "ethereum", "connection": "ws", "provider_id": "p1",
         "method": "eth_call"},
    ],
}

KEYS_BODY = [
    {"cu_spent_today": 1.5,
     "key": {"api_key": "abcdef1234567890", "status": True, "name": "main",
             "cu_day_limit": 1000},
     "public_keys": []},
    {"cu_spent_today": 0.25,
     "key": {"api_key": "zzzzzz9999999999", "status": False, "name": "old"}},
]

NODECORE_OWNER_BODY = {"owner_id": "owner-1", "name": "honeycomb",
                       "api_key": "ownersecret12345678",
                       "nested": {"auth_token": "nestedtoken123456"}}
NODECORE_KEYS_BODY = [
    {"key_id": "nodecore-key-1", "api_key": "ncsecret12345678",
     "ip_whitelist": [], "methods_whitelist": ["eth_call"]},
]

PROM_BODY = (
    "# HELP drpc_client_balance Balance of dRPC client\n"
    "# TYPE drpc_client_balance gauge\n"
    "drpc_client_balance 12.5\n"
    "drpc_client_requests_count 17\n"
    "drpc_client_cu_count 4.25\n"
)


class StubHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep the test output clean
        pass

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802 (http.server API)
        server = self.server
        server.seen.append({"path": self.path,
                            "authorization": self.headers.get("Authorization"),
                            "api_token": self.headers.get("X-Api-Token")})
        path = self.path.split("?")[0]
        if path == "/api/metrics/json":
            self._send(200, json.dumps(STATS_BODY).encode(), "application/json")
            return
        if path == "/api/metrics/prom":
            self._send(200, PROM_BODY.encode(), "text/plain")
            return
        if path == "/api/team/keys/list":
            self._send(200, json.dumps(KEYS_BODY).encode(), "application/json")
            return
        if path == "/nodecore/owners/owner-1":
            self._send(200, json.dumps(NODECORE_OWNER_BODY).encode(), "application/json")
            return
        if path == "/nodecore/owners/owner-1/keys":
            self._send(200, json.dumps(NODECORE_KEYS_BODY).encode(), "application/json")
            return
        self._send(401, b"Unauthorized", "text/plain")


class StubServerMixin:
    def start_stub(self) -> str:
        port_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        port_sock.bind(("127.0.0.1", 0))
        port = port_sock.getsockname()[1]
        port_sock.close()
        server = ThreadingHTTPServer(("127.0.0.1", port), StubHandler)
        server.seen = []
        server.daemon_threads = True
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.stub = server
        return "http://127.0.0.1:{}".format(port)

    def clean_env(self) -> None:
        for name in (ENV_STATISTICS, ENV_KEYS, ENV_NODECORE, ENV_OWNER):
            os.environ.pop(name, None)


class TestStatisticsClient(StubServerMixin, unittest.TestCase):
    def setUp(self):
        self.base = self.start_stub()
        self.clean_env()

    def test_summary_totals_and_bearer_header(self):
        client = StatisticsClient(token="stats-token", base_url=self.base)
        result = client.summary("day")
        self.assertEqual(result["balance"], 12.5)
        self.assertEqual(result["rows"], 3)
        self.assertEqual(result["requests"], 17)
        self.assertAlmostEqual(result["cu"], 4.25, places=6)
        self.assertEqual(result["by_network"]["ethereum"]["requests"], 12)
        self.assertEqual(result["by_network"]["base"]["requests"], 5)
        self.assertEqual(len(result["by_key"]), 2)
        self.assertEqual(self.stub.seen[0]["authorization"], "Bearer stats-token")
        self.assertIn("range=day", self.stub.seen[0]["path"])
        # key ids in the response are masked too
        self.assertNotIn("k_alpha_123456789", json.dumps(result["by_key"]))

    def test_prometheus_samples(self):
        result = StatisticsClient(token="stats-token", base_url=self.base).prometheus()
        self.assertEqual(result["samples"]["drpc_client_requests_count"], 17.0)
        self.assertEqual(result["samples"]["drpc_client_balance"], 12.5)

    def test_bad_range_refuses_before_any_request(self):
        client = StatisticsClient(token="stats-token", base_url=self.base)
        with self.assertRaises(DrpcConfigError):
            client.summary("year")
        self.assertEqual(self.stub.seen, [])

    def test_missing_token_refuses_before_any_request(self):
        with self.assertRaises(DrpcConfigError) as ctx:
            StatisticsClient(base_url=self.base).summary("day")
        self.assertIn(ENV_STATISTICS, str(ctx.exception))
        self.assertEqual(self.stub.seen, [])

    def test_401_becomes_drpc_error(self):
        client = StatisticsClient(token="stats-token", base_url=self.base)
        with self.assertRaises(DrpcError) as ctx:
            client.get_json("/nope")
        self.assertEqual(ctx.exception.status, 401)
        self.assertIn("401", str(ctx.exception))


class TestKeysClient(StubServerMixin, unittest.TestCase):
    def setUp(self):
        self.base = self.start_stub()
        self.clean_env()

    def test_list_keys_masks_api_key(self):
        result = KeysClient(token="keys-token", base_url=self.base).list_keys()
        self.assertEqual(result["key_count"], 2)
        self.assertEqual(result["enabled"], 1)
        self.assertAlmostEqual(result["cu_spent_today"], 1.75, places=6)
        rendered = json.dumps(result)
        self.assertNotIn("abcdef1234567890", rendered)
        self.assertNotIn("zzzzzz9999999999", rendered)
        self.assertIn("****7890", rendered)
        self.assertEqual(self.stub.seen[0]["authorization"], "Bearer keys-token")


class TestNodeCoreClient(StubServerMixin, unittest.TestCase):
    def setUp(self):
        self.base = self.start_stub()
        self.clean_env()

    def test_keys_use_api_token_header_and_mask(self):
        client = NodeCoreClient(token="nodecore-token", owner_id="owner-1", base_url=self.base)
        result = client.keys()
        self.assertEqual(result["owner_id"], "owner-1")
        self.assertEqual(result["key_count"], 1)
        self.assertNotIn("ncsecret12345678", json.dumps(result))
        self.assertIn("****5678", json.dumps(result))
        self.assertEqual(self.stub.seen[0]["api_token"], "nodecore-token")
        self.assertIsNone(self.stub.seen[0]["authorization"])
        self.assertTrue(self.stub.seen[0]["path"].startswith("/nodecore/owners/owner-1/keys"))

    def test_owner_record(self):
        client = NodeCoreClient(token="nodecore-token", owner_id="owner-1", base_url=self.base)
        result = client.owner()
        self.assertEqual(result["owner"]["name"], "honeycomb")
        # The owner record is a blob this code does not model: a credential-shaped field
        # must be masked in the answer, or the tool prints the account's key. A surviving
        # mutant from the 2026-12-13 scan was this masking being dropped from owner().
        rendered = json.dumps(result)
        self.assertNotIn("ownersecret12345678", rendered)
        self.assertNotIn("nestedtoken123456", rendered)
        self.assertIn("****5678", result["owner"]["api_key"])

    def test_missing_owner_id_refuses(self):
        client = NodeCoreClient(token="nodecore-token", owner_id="", base_url=self.base)
        with self.assertRaises(DrpcConfigError) as ctx:
            client.keys()
        self.assertIn(ENV_OWNER, str(ctx.exception))
        self.assertEqual(self.stub.seen, [])

    def test_owner_id_from_env(self):
        os.environ[ENV_OWNER] = "owner-1"
        self.addCleanup(os.environ.pop, ENV_OWNER, None)
        result = NodeCoreClient(token="nodecore-token", base_url=self.base).keys()
        self.assertEqual(result["owner_id"], "owner-1")


class TestRedactTree(unittest.TestCase):
    def test_a_nested_credential_is_masked_and_a_label_is_kept(self):
        payload = {
            "name": "honeycomb",
            "api_key": "ncsecret12345678",
            "nested": {"token": "tok-abcdefghijkl", "label": "keep me"},
            "list": [{"secret": "s3cr3t-value-1"}],
        }
        out = redact_tree(payload)
        rendered = json.dumps(out)
        for value in ("ncsecret12345678", "tok-abcdefghijkl", "s3cr3t-value-1"):
            self.assertNotIn(value, rendered)
        self.assertEqual(out["nested"]["label"], "keep me")
        self.assertEqual(out["name"], "honeycomb")
        self.assertIn("****5678", out["api_key"])

    def test_a_field_the_code_does_not_model_is_still_masked(self):
        # The NodeCore owner record is a blob this code does not model. A field
        # named like a credential must be masked anyway, or a token is printed.
        out = redact_tree({"owner_id": "owner-1", "auth_token": "abcdef1234567890",
                           "private_key": "0xdeadbeefcafebabe"})
        self.assertEqual(out["auth_token"], "****7890")
        self.assertEqual(out["private_key"], "****babe")
        self.assertEqual(out["owner_id"], "owner-1")


class TestConfiguration(unittest.TestCase):
    def setUp(self):
        for name in (ENV_STATISTICS, ENV_KEYS, ENV_NODECORE, ENV_OWNER):
            os.environ.pop(name, None)

    def test_nothing_configured(self):
        report = configuration()
        self.assertFalse(report["statistics"]["token_set"])
        self.assertFalse(report["keys"]["token_set"])
        self.assertFalse(report["nodecore"]["token_set"])
        self.assertFalse(report["nodecore"]["owner_id_set"])
        self.assertIn("read-only", report["mode"])

    def test_tokens_never_returned(self):
        os.environ[ENV_STATISTICS] = "secret-stats-value-1234"
        os.environ[ENV_KEYS] = "secret-keys-value-1234"
        os.environ[ENV_NODECORE] = "secret-nodecore-value-1234"
        os.environ[ENV_OWNER] = "owner-1"
        self.addCleanup(os.environ.pop, ENV_STATISTICS, None)
        self.addCleanup(os.environ.pop, ENV_KEYS, None)
        self.addCleanup(os.environ.pop, ENV_NODECORE, None)
        self.addCleanup(os.environ.pop, ENV_OWNER, None)
        report = configuration()
        self.assertTrue(report["statistics"]["token_set"])
        self.assertTrue(report["nodecore"]["owner_id_set"])
        rendered = json.dumps(report)
        self.assertNotIn("secret-stats-value-1234", rendered)
        self.assertNotIn("secret-keys-value-1234", rendered)
        self.assertNotIn("secret-nodecore-value-1234", rendered)

    def test_mask_secret(self):
        self.assertEqual(mask_secret("abcdef1234567890"), "****7890")
        self.assertEqual(mask_secret("short"), "****")
        self.assertEqual(mask_secret(None), None)


class TestOverview(StubServerMixin, unittest.TestCase):
    def setUp(self):
        self.base = self.start_stub()
        self.clean_env()

    def test_all_three_sections(self):
        result = overview(
            "day",
            statistics=StatisticsClient(token="s", base_url=self.base),
            keys=KeysClient(token="k", base_url=self.base),
            nodecore=NodeCoreClient(token="n", owner_id="owner-1", base_url=self.base),
        )
        self.assertTrue(result["ok"])
        self.assertEqual(result["sections_ok"], 3)
        self.assertEqual(result["sections_total"], 3)
        self.assertEqual(result["requests_attempted"], 3)
        self.assertEqual(result["sections"]["keys"]["key_count"], 2)
        self.assertEqual(result["errors"], {})
        self.assertNotIn("abcdef1234567890", json.dumps(result))

    def test_missing_credentials_are_reported_not_attempted(self):
        result = overview(
            "day",
            statistics=StatisticsClient(token="", base_url=self.base),
            keys=KeysClient(token="", base_url=self.base),
            nodecore=NodeCoreClient(token="", owner_id="", base_url=self.base),
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["requests_attempted"], 0)
        self.assertEqual(result["sections_ok"], 0)
        self.assertEqual(sorted(result["errors"]), ["keys", "nodecore", "statistics"])
        self.assertEqual(self.stub.seen, [])

    def test_presence_booleans(self):
        self.assertEqual(presence(), {"statistics": False, "keys": False,
                                      "nodecore": False, "owner_id": False})


class TestRouterAndMcpWiring(unittest.TestCase):
    def setUp(self):
        for name in (ENV_STATISTICS, ENV_KEYS, ENV_NODECORE, ENV_OWNER):
            os.environ.pop(name, None)
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.app = HoneycombApp(
            root=REPO_ROOT,
            vault_path=os.path.join(self._tmp.name, "vault_store.db"),
            host="127.0.0.1", port=0, rate_limit=1000, rate_window=60.0,
            log=lambda msg: None,
        )
        self.addCleanup(self.app.close)

    def test_intents(self):
        self.assertEqual(parse_intent("drpc stats")["args"]["op"], "statistics")
        self.assertEqual(parse_intent("drpc keys")["args"]["op"], "keys")
        self.assertEqual(parse_intent("nodecore keys")["args"]["op"], "nodecore")
        self.assertEqual(parse_intent("drpc usage last week")["args"]["range"], "week")
        self.assertEqual(parse_intent("drpc prom")["args"]["op"], "prom")
        self.assertEqual(parse_intent("drpc overview")["args"]["op"], "overview")
        self.assertEqual(parse_intent("drpc setup")["args"]["op"], "config")
        self.assertEqual(parse_intent("drpc tokens ready?")["args"]["op"], "config")

    def test_router_refuses_without_token(self):
        payload = self.app.router.route("drpc stats")
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["intent"], "drpc")
        self.assertIn(ENV_STATISTICS, payload["summary"])

    def test_drpc_setup_reports_missing_names_only(self):
        payload = self.app.router.route("drpc setup")
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["intent"], "drpc")
        self.assertIn("statistics", payload["summary"])
        result = payload["result"]
        self.assertFalse(result["present"]["statistics"])
        self.assertIn("env_file", result)

    def test_mcp_tools_registered(self):
        names = {t["name"] for t in self.app.mcp.tools.values()}
        for expected in ("drpc_status", "drpc_statistics", "drpc_keys", "drpc_nodecore",
                         "drpc_overview", "drpc_prometheus", "honeycomb_env"):
            self.assertIn(expected, names)
        self.assertEqual(len(names), 23)

    def test_mcp_honeycomb_env_tool(self):
        result = self.app.mcp.call_tool("honeycomb_env", {})
        payload = json.loads(result["content"][0]["text"])
        self.assertIn("env_file", payload)
        self.assertFalse(payload["present"]["statistics"])
        self.assertIn("no value is returned", payload["note"])

    def test_mcp_drpc_status_tool(self):
        result = self.app.mcp.call_tool("drpc_status", {})
        payload = json.loads(result["content"][0]["text"])
        self.assertFalse(payload["statistics"]["token_set"])
        self.assertEqual(payload["rate_limit_per_minute"], 10)

    def test_mcp_drpc_statistics_refusal_is_flagged(self):
        result = self.app.mcp.call_tool("drpc_statistics", {"range": "day"})
        self.assertTrue(result["isError"])
        self.assertIn(ENV_STATISTICS, result["content"][0]["text"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
