"""The HTTP surface is safe by default (readiness R-SEC-1).

Ledger item ready-token-auth-on-mcp-chat-sse-beyond-loopback. Before this fix
POST /mcp, POST /chat, POST /messages and GET /sse answered anyone, the server
bound 0.0.0.0 by default and every answer carried `Access-Control-Allow-Origin: *`,
so any device on the LAN, or any web page open in a browser on the same machine,
could call all 23 tools (perform_system_update included).

These tests start the real server (`bind_http_server` with a real HoneycombApp,
and `honeycomb_mcp_server.main`) on free ports and speak real HTTP to it. No
stand-in replaces the server or the socket.
"""

from __future__ import annotations

import http.client
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import honeycomb_mcp_server
from honeycomb import httpd
from honeycomb.app import HoneycombApp
from honeycomb.ui import render_ui

TOKEN = "test-http-token-not-real-0123456789"
SETTINGS = ("HONEYCOMB_HTTP_TOKEN", "HONEYCOMB_CORS_ORIGINS", "HONEYCOMB_HOST")
INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}


def free_port() -> int:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def clean_env() -> dict:
    return {k: v for k, v in os.environ.items() if k not in SETTINGS}


class LiveServer:
    """Start the real HTTP server in a thread; stop it on close()."""

    def __init__(self, test: unittest.TestCase, host: str, **kwargs) -> None:
        tmp = tempfile.TemporaryDirectory()
        test.addCleanup(tmp.cleanup)
        self.app = HoneycombApp(root=REPO_ROOT,
                                vault_path=os.path.join(tmp.name, "auth.db"),
                                host=host, port=0, rate_limit=1000,
                                rate_window=60.0, log=lambda m: None)
        test.addCleanup(self.app.close)
        self.server, self.port, _ = httpd.bind_http_server(
            self.app, host=host, port=free_port(), log=lambda m: None, **kwargs)
        self.app.port = self.port
        self.thread = threading.Thread(target=self.server.serve_forever,
                                       kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        test.addCleanup(self.close)

    def close(self) -> None:
        self.server.stop_event.set()
        for channel in list(self.server.sse_sessions.values()):
            channel.put(None)
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def request(self, method: str, path: str, body=None, headers=None, read=True):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            data = None if body is None else json.dumps(body).encode()
            hdrs = {"Content-Type": "application/json"}
            hdrs.update(headers or {})
            conn.request(method, path, body=data, headers=hdrs)
            res = conn.getresponse()
            if read:
                raw = res.read()
            else:
                raw = res.readline()
            return res.status, {k.lower(): v for k, v in res.getheaders()}, raw
        finally:
            conn.close()


def bearer(token: str) -> dict:
    return {"Authorization": "Bearer " + token}


class SafeDefaults(unittest.TestCase):
    def test_default_bind_is_loopback(self) -> None:
        with mock.patch.dict(os.environ, clean_env(), clear=True):
            server, _, _ = httpd.bind_http_server(None, port=free_port(), log=lambda m: None)
        try:
            self.assertEqual(server.server_address[0], "127.0.0.1")
        finally:
            server.server_close()

    def test_cli_default_host_is_loopback(self) -> None:
        with mock.patch.dict(os.environ, clean_env(), clear=True):
            args = honeycomb_mcp_server.build_parser().parse_args([])
            self.assertEqual(honeycomb_mcp_server.resolve_host(args), "127.0.0.1")

    def test_non_loopback_bind_without_token_is_refused(self) -> None:
        port = free_port()
        with mock.patch.dict(os.environ, clean_env(), clear=True), \
                self.assertRaises(httpd.InsecureBindError):
            httpd.bind_http_server(None, host="0.0.0.0", port=port, log=lambda m: None)
        probe = socket.socket()
        try:
            self.assertNotEqual(probe.connect_ex(("127.0.0.1", port)), 0,
                                "nothing may be listening after a refused bind")
        finally:
            probe.close()

    def test_short_token_does_not_open_a_non_loopback_bind(self) -> None:
        with self.assertRaises(httpd.InsecureBindError):
            httpd.bind_http_server(None, host="0.0.0.0", port=free_port(),
                                   log=lambda m: None, token="short")

    def test_main_refuses_open_lan_bind(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        port = free_port()
        cmd = [sys.executable, os.path.join(REPO_ROOT, "honeycomb_mcp_server.py"),
               "--hybrid", str(port), "--host", "0.0.0.0",
               "--vault", os.path.join(tmp.name, "v.db"),
               "--env-file", os.path.join(tmp.name, "no-such.env")]
        proc = subprocess.Popen(cmd, cwd=tmp.name, env=clean_env(),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True)
        try:
            out, err = proc.communicate(timeout=20)
        except subprocess.TimeoutExpired:
            proc.kill()
            out, err = proc.communicate()
            self.fail("server started on 0.0.0.0 with no token: " + (out + err)[-500:])
        self.assertEqual(proc.returncode, 2, out + err)
        self.assertIn("HONEYCOMB_HTTP_TOKEN", err)

    def test_settings_are_read_from_the_environment(self) -> None:
        env = {"HONEYCOMB_HTTP_TOKEN": "  " + TOKEN + "  ",
               "HONEYCOMB_CORS_ORIGINS": "http://a.lan:8080, *, ,https://b.example"}
        settings = httpd.http_settings(env)
        self.assertEqual(settings["token"], TOKEN)
        self.assertEqual(settings["cors_origins"], ("http://a.lan:8080", "https://b.example"))
        self.assertEqual(httpd.http_settings({}), {"token": "", "cors_origins": ()})

    def test_is_loopback(self) -> None:
        for host in ("127.0.0.1", "127.0.0.2", "localhost", "::1"):
            self.assertTrue(httpd.is_loopback(host), host)
        for host in ("0.0.0.0", "", "::", "192.168.1.20", "10.0.0.5", "example.com"):
            self.assertFalse(httpd.is_loopback(host), host)

    def test_check_bind_allowed(self) -> None:
        httpd.check_bind_allowed("127.0.0.1", "")
        httpd.check_bind_allowed("0.0.0.0", TOKEN)
        for host, token in (("0.0.0.0", ""), ("::", ""), ("192.168.1.20", "short")):
            with self.assertRaises(httpd.InsecureBindError):
                httpd.check_bind_allowed(host, token)

    def test_render_ui_sends_the_token(self) -> None:
        html = render_ui()
        self.assertIn('h["Authorization"] = "Bearer " + t', html)
        self.assertIn("sessionStorage", html)

    def test_harden_streams_forces_utf8(self) -> None:
        out = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
        err = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
        self.addCleanup(out.close)
        self.addCleanup(err.close)
        with mock.patch.object(sys, "stdout", out), mock.patch.object(sys, "stderr", err), \
                mock.patch.dict(os.environ, clean_env(), clear=True):
            honeycomb_mcp_server.harden_streams()
        self.assertEqual(out.encoding.lower().replace("-", ""), "utf8")
        self.assertEqual(err.encoding.lower().replace("-", ""), "utf8")

    def test_lan_addresses_are_not_loopback(self) -> None:
        for ip in honeycomb_mcp_server.lan_addresses():
            self.assertFalse(ip.startswith("127."), ip)

    def test_banner_names_auth_state_but_never_the_token(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app = HoneycombApp(root=REPO_ROOT, vault_path=os.path.join(tmp.name, "b.db"),
                           host="127.0.0.1", port=0, log=lambda m: None)
        self.addCleanup(app.close)
        for token, expect in ((TOKEN, "bearer token required"), ("", "none (loopback bind only)")):
            env = clean_env()
            if token:
                env["HONEYCOMB_HTTP_TOKEN"] = token
            out = io.StringIO()
            with mock.patch.dict(os.environ, env, clear=True), mock.patch.object(sys, "stderr", out):
                honeycomb_mcp_server.print_banner(app, 8080, 8080, None, False, "127.0.0.1")
            self.assertIn(expect, out.getvalue())
            self.assertNotIn(TOKEN, out.getvalue())

    def test_bearer_ok_compares_whole_token(self) -> None:
        self.assertTrue(httpd.bearer_ok("Bearer " + TOKEN, TOKEN))
        self.assertTrue(httpd.bearer_ok("bearer " + TOKEN, TOKEN))
        for bad in ("", "Bearer", "Bearer " + TOKEN[:1], "Bearer " + TOKEN[:-1],
                    "Bearer " + TOKEN + "x", TOKEN, "Basic " + TOKEN):
            self.assertFalse(httpd.bearer_ok(bad, TOKEN), bad)
        self.assertFalse(httpd.bearer_ok("Bearer anything", ""))


class TokenOnTheLan(unittest.TestCase):
    def setUp(self) -> None:
        self.live = LiveServer(self, "0.0.0.0", token=TOKEN, cors_origins=())

    def test_mcp_needs_the_token(self) -> None:
        status, headers, _ = self.live.request("POST", "/mcp", INIT)
        self.assertEqual(status, 401)
        self.assertIn("bearer", headers.get("www-authenticate", "").lower())
        for bad in ("nope", TOKEN[:1], TOKEN[:-1], TOKEN + "x"):
            status, _, _ = self.live.request("POST", "/mcp", INIT, bearer(bad))
            self.assertEqual(status, 401, bad)
        status, _, raw = self.live.request("POST", "/mcp", INIT, bearer(TOKEN))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["id"], 1)

    def test_tools_call_without_token_runs_nothing(self) -> None:
        call = {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                "params": {"name": "perform_system_update", "arguments": {}}}
        status, _, raw = self.live.request("POST", "/mcp", call)
        self.assertEqual(status, 401)
        self.assertNotIn(b"result", raw)

    def test_chat_needs_the_token(self) -> None:
        status, _, _ = self.live.request("POST", "/chat", {"prompt": "status"})
        self.assertEqual(status, 401)
        status, _, _ = self.live.request("POST", "/chat", {"prompt": "status"}, bearer(TOKEN))
        self.assertIn(status, (200, 422))

    def test_messages_needs_the_token(self) -> None:
        status, _, _ = self.live.request("POST", "/messages?sessionId=x", INIT)
        self.assertEqual(status, 401)
        status, _, _ = self.live.request("POST", "/messages?sessionId=x", INIT, bearer(TOKEN))
        self.assertEqual(status, 404)  # past the auth check: unknown session

    def test_sse_needs_the_token(self) -> None:
        status, _, _ = self.live.request("GET", "/sse", read=False)
        self.assertEqual(status, 401)
        status, headers, first = self.live.request("GET", "/sse", headers=bearer(TOKEN), read=False)
        self.assertEqual(status, 200)
        self.assertIn("text/event-stream", headers.get("content-type", ""))
        self.assertTrue(first.startswith(b"event: endpoint"), first)

    def test_delete_mcp_needs_the_token(self) -> None:
        status, _, _ = self.live.request("DELETE", "/mcp")
        self.assertEqual(status, 401)
        status, _, _ = self.live.request("DELETE", "/mcp", headers=bearer(TOKEN))
        self.assertEqual(status, 204)

    def test_health_and_ui_stay_open(self) -> None:
        self.assertEqual(self.live.request("GET", "/health")[0], 200)
        status, _, html = self.live.request("GET", "/ui")
        self.assertEqual(status, 200)
        self.assertIn(b'h["Authorization"] = "Bearer " + t', html)
        self.assertIn(b"res.status === 401", html)


class TokenOnLoopback(unittest.TestCase):
    def test_token_set_is_required_on_loopback_too(self) -> None:
        live = LiveServer(self, "127.0.0.1", token=TOKEN, cors_origins=())
        self.assertEqual(live.request("POST", "/mcp", INIT)[0], 401)
        self.assertEqual(live.request("POST", "/mcp", INIT, bearer(TOKEN))[0], 200)

    def test_loopback_without_token_stays_open(self) -> None:
        live = LiveServer(self, "127.0.0.1", token="", cors_origins=())
        self.assertEqual(live.request("POST", "/mcp", INIT)[0], 200)

    def test_token_comes_from_the_setting(self) -> None:
        env = clean_env()
        env["HONEYCOMB_HTTP_TOKEN"] = TOKEN
        with mock.patch.dict(os.environ, env, clear=True):
            live = LiveServer(self, "0.0.0.0")
        self.assertEqual(live.request("POST", "/mcp", INIT)[0], 401)
        self.assertEqual(live.request("POST", "/mcp", INIT, bearer(TOKEN))[0], 200)


class CorsAllowList(unittest.TestCase):
    ORIGIN = "http://phone.lan:8080"

    def test_no_wildcard_by_default(self) -> None:
        with mock.patch.dict(os.environ, clean_env(), clear=True):
            live = LiveServer(self, "127.0.0.1")
        for method, path, body in (("POST", "/mcp", INIT), ("GET", "/health", None),
                                   ("OPTIONS", "/mcp", None)):
            _, headers, _ = live.request(method, path, body, {"Origin": "http://evil.example"})
            self.assertNotIn("access-control-allow-origin", headers, path)

    def test_listed_origin_is_echoed_and_others_are_not(self) -> None:
        live = LiveServer(self, "127.0.0.1", token="", cors_origins=(self.ORIGIN,))
        _, headers, _ = live.request("POST", "/mcp", INIT, {"Origin": self.ORIGIN})
        self.assertEqual(headers.get("access-control-allow-origin"), self.ORIGIN)
        self.assertIn("Origin", headers.get("vary", ""))
        status, headers, _ = live.request("OPTIONS", "/mcp", None, {"Origin": self.ORIGIN})
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("access-control-allow-origin"), self.ORIGIN)
        _, headers, _ = live.request("POST", "/mcp", INIT, {"Origin": "http://evil.example"})
        self.assertNotIn("access-control-allow-origin", headers)

    def test_wildcard_setting_is_ignored(self) -> None:
        env = clean_env()
        env["HONEYCOMB_CORS_ORIGINS"] = "*"
        with mock.patch.dict(os.environ, env, clear=True):
            live = LiveServer(self, "127.0.0.1")
        _, headers, _ = live.request("GET", "/health", None, {"Origin": "http://evil.example"})
        self.assertNotIn("access-control-allow-origin", headers)


if __name__ == "__main__":
    unittest.main()
