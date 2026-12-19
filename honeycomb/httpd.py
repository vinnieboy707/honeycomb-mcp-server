"""HTTP layer: POST /chat, POST /mcp, GET /sse, GET /ui, port failover.

Runbook §3: "Port 8080 in use -> fail over to 8081 automatically, log the
switch." `bind_http_server` does exactly that and returns which port it landed on
plus the port it wanted, so the caller can log the switch.

Safe by default (readiness R-SEC-1):
  * the bind is 127.0.0.1 unless the caller (or HONEYCOMB_HOST) names another;
  * a bind that is not loopback is refused unless HONEYCOMB_HTTP_TOKEN is set
    (at least MIN_TOKEN_LENGTH characters);
  * when a token is set, POST /mcp, POST /chat, POST /messages, GET /sse and
    DELETE /mcp need `Authorization: Bearer <token>` (constant-time compare);
    /health, /ui and /manifest stay open;
  * CORS answers only the origins listed in HONEYCOMB_CORS_ORIGINS (comma
    separated); `*` is ignored, and with no list no CORS header is sent.
"""

from __future__ import annotations

import errno
import hmac
import ipaddress
import json
import os
import queue
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, Iterable, Mapping, Optional, Tuple
from urllib.parse import parse_qs, urlparse

from . import AGENT_SIGIL, SERVER_NAME, VERSION
from .drpc import presence as drpc_presence
from .ui import render_ui

MAX_BODY_BYTES = 2 * 1024 * 1024
SSE_HEARTBEAT_SECONDS = 15
DEFAULT_HOST = "127.0.0.1"
TOKEN_VAR = "HONEYCOMB_HTTP_TOKEN"
CORS_VAR = "HONEYCOMB_CORS_ORIGINS"
MIN_TOKEN_LENGTH = 16
# Routes that run tools or carry tool results; they need the token when one is set.
PROTECTED = {("POST", "/mcp"), ("POST", "/chat"), ("POST", "/messages"),
             ("GET", "/sse"), ("DELETE", "/mcp")}


class InsecureBindError(ValueError):
    """Raised when asked to listen beyond loopback without a usable token."""


def is_loopback(host: str) -> bool:
    """True only for a loopback bind: localhost, 127.0.0.0/8 or ::1."""
    name = (host or "").strip().strip("[]")
    if name.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(name).is_loopback
    except ValueError:
        return False


def http_settings(environ: Optional[Mapping[str, str]] = None) -> Dict[str, Any]:
    """Read the token and the CORS origin list from the environment.

    Returns {"token": str, "cors_origins": tuple}. Blank entries and `*` are
    dropped from the origin list, so a wildcard can never be configured.
    """
    env = os.environ if environ is None else environ
    token = (env.get(TOKEN_VAR) or "").strip()
    origins = tuple(o.strip() for o in (env.get(CORS_VAR) or "").split(",")
                    if o.strip() and o.strip() != "*")
    return {"token": token, "cors_origins": origins}


def bearer_ok(header: Optional[str], token: str) -> bool:
    """True when `header` is exactly `Bearer <token>` (constant-time compare).

    An empty token never matches, and a prefix or a longer value is refused.
    """
    if not token:
        return False
    value = (header or "").strip()
    if value[:7].lower() != "bearer ":
        return False
    given = value[7:].strip().encode("utf-8")
    return hmac.compare_digest(given, token.encode("utf-8"))


def check_bind_allowed(host: str, token: str) -> None:
    """Raise InsecureBindError for a non-loopback bind without a long enough token."""
    if is_loopback(host):
        return
    if not token:
        raise InsecureBindError(
            "refusing to listen on {!r} without a token: set {} (at least {} "
            "characters) to serve beyond this machine, or bind 127.0.0.1".format(
                host, TOKEN_VAR, MIN_TOKEN_LENGTH))
    if len(token) < MIN_TOKEN_LENGTH:
        raise InsecureBindError(
            "refusing to listen on {!r}: {} is shorter than {} characters".format(
                host, TOKEN_VAR, MIN_TOKEN_LENGTH))


class HoneycombHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: Tuple[str, int],
        handler: type,
        app: Any = None,
        log: Optional[Callable[[str], None]] = None,
        token: str = "",
        cors_origins: Iterable[str] = (),
    ) -> None:
        self.app = app
        self.token = token
        self.cors_origins = frozenset(cors_origins)
        self.log = log or (lambda msg: sys.stderr.write(msg + "\n"))
        self.stop_event = threading.Event()
        self.sse_sessions: Dict[str, "queue.Queue[Any]"] = {}
        super().__init__(server_address, handler)


class HoneycombHandler(BaseHTTPRequestHandler):
    server_version = "HoneycombMCP/" + VERSION
    protocol_version = "HTTP/1.1"

    # -- helpers -------------------------------------------------------------
    def _cors(self) -> None:
        """Send CORS headers only for an Origin on the server's allow-list.

        No list (the default) means no CORS header at all, so a page from
        another origin cannot read any answer. /ui is same-origin and needs none.
        """
        origin = self.headers.get("Origin") or ""
        if not origin or origin not in getattr(self.server, "cors_origins", ()):
            return
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, Accept, Authorization, Mcp-Session-Id, Last-Event-ID",
        )
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status: int, payload: Any, extra: Optional[Dict[str, str]] = None) -> None:
        body = json.dumps(payload, default=str, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._cors()
            for key, value in (extra or {}).items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def _send_text(self, status: int, text: str, content_type: str,
                   extra: Optional[Dict[str, str]] = None) -> None:
        body = text.encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._cors()
            for key, value in (extra or {}).items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def _read_json(self) -> Tuple[Optional[Any], Optional[str]]:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, "invalid Content-Length"
        if length <= 0:
            return None, "empty request body"
        if length > MAX_BODY_BYTES:
            return None, "request body larger than {} bytes".format(MAX_BODY_BYTES)
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8", errors="replace")), None
        except json.JSONDecodeError as exc:
            return None, "invalid JSON: {}".format(exc)

    def _client_key(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0]

    def _app(self) -> Any:
        return getattr(self.server, "app", None)

    def _authorized(self, method: str, path: str) -> bool:
        """Answer 401 and return False when a protected route lacks the token."""
        token = getattr(self.server, "token", "")
        if not token or (method, path) not in PROTECTED:
            return True
        if bearer_ok(self.headers.get("Authorization"), token):
            return True
        self.close_connection = True
        self._send_json(401, {"ok": False, "error": "missing or wrong bearer token",
                              "hint": "send Authorization: Bearer <{}>".format(TOKEN_VAR)},
                        {"WWW-Authenticate": 'Bearer realm="honeycomb"'})
        return False

    def log_message(self, fmt: str, *args: Any) -> None:
        message = "%s %s" % (self.address_string(), fmt % args)
        app = self._app()
        if app is not None and hasattr(app, "log"):
            app.log(message)
        else:
            sys.stderr.write(message + "\n")

    # -- verbs ---------------------------------------------------------------
    def do_OPTIONS(self) -> None:  # noqa: N802 (http.server API)
        try:
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        app = self._app()

        if path == "/":
            self._send_text(302, "", "text/plain; charset=utf-8",
                            {"Location": "/ui"})
            return
        if path in ("/ui", "/index.html"):
            self._send_text(
                200,
                render_ui(version=VERSION, server=SERVER_NAME,
                          sigil=AGENT_SIGIL, port=getattr(app, "port", 0)),
                "text/html; charset=utf-8",
            )
            return
        if path == "/health":
            if app is None:
                self._send_json(503, {"status": "no-app"})
                return
            try:
                cells = app.cells.count()
                vault = app.vault.stats()
            except Exception as exc:
                self._send_json(500, {"status": "degraded", "error": str(exc)})
                return
            self._send_json(200, {
                "status": "ok",
                "server": {"name": SERVER_NAME, "version": VERSION},
                "port": getattr(app, "port", None),
                "host": getattr(app, "host", None),
                "pid": os.getpid(),
                "uptime_seconds": round(time.time() - app.started_at, 3),
                "cells": cells,
                "vault": {"path": vault["path"], "journal_mode": vault["journal_mode"],
                          "chat_rows": vault["chat_rows"]},
                "rate_limiter": app.limiter.stats(),
                "credentials": {
                    "env_file": getattr(app, "env_report", None),
                    "drpc": drpc_presence(),
                },
                "transports": ["stdio", "POST /mcp", "GET /sse", "POST /chat", "GET /ui"],
            })
            return
        if path == "/manifest":
            if app is None:
                self._send_json(503, {"status": "no-app"})
                return
            manifest = app.load_manifest()
            if not manifest:
                self._send_json(404, {"error": "manifest not found",
                                      "expected": app.manifest_path})
                return
            self._send_json(200, manifest)
            return
        if path == "/sse":
            if self._authorized("GET", path):
                self._handle_sse()
            return
        if path == "/mcp":
            self._send_json(405, {
                "error": "use POST /mcp for JSON-RPC, or GET /sse for the SSE transport",
                "allow": "POST, DELETE, OPTIONS",
            }, {"Allow": "POST, DELETE, OPTIONS"})
            return
        self._send_json(404, {"error": "not found", "path": parsed.path,
                              "routes": ["/ui", "/health", "/chat", "/mcp", "/sse",
                                         "/messages", "/manifest"]})

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        app = self._app()
        if not self._authorized("POST", path):
            return
        if app is None:
            self._send_json(503, {"error": "server has no application bound"})
            return

        if path == "/chat":
            self._handle_chat()
            return
        if path == "/mcp":
            self._handle_mcp_post()
            return
        if path == "/messages":
            self._handle_sse_message(parse_qs(parsed.query))
            return
        self._send_json(404, {"error": "not found", "path": parsed.path})

    def do_DELETE(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path.rstrip("/") == "/mcp":
            if not self._authorized("DELETE", "/mcp"):
                return
            session_id = self.headers.get("Mcp-Session-Id")
            if session_id:
                self.server.sse_sessions.pop(session_id, None)
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self._send_json(404, {"error": "not found", "path": parsed.path})

    # -- /chat ---------------------------------------------------------------
    def _handle_chat(self) -> None:
        app = self._app()
        allowed, remaining, retry_after = app.limiter.check(self._client_key())
        if not allowed:
            self._send_json(429, {
                "ok": False,
                "error": "rate limit exceeded: {}/{}s".format(
                    app.limiter.limit, app.limiter.window),
                "retry_after_seconds": retry_after,
                "sigil": AGENT_SIGIL,
            }, {"Retry-After": str(retry_after),
                "X-RateLimit-Limit": str(app.limiter.limit),
                "X-RateLimit-Remaining": "0"})
            return

        payload, error = self._read_json()
        if error:
            self._send_json(400, {"ok": False, "error": error, "sigil": AGENT_SIGIL})
            return
        if not isinstance(payload, dict):
            self._send_json(400, {"ok": False, "error": "body must be a JSON object",
                                  "expected": {"prompt": "scan my directories"}})
            return

        prompt = ""
        for key in ("prompt", "message", "command", "input", "q"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                prompt = value.strip()
                break
        if not prompt:
            self._send_json(400, {
                "ok": False,
                "error": "no prompt in body; send {\"prompt\": \"scan my directories\"}",
                "sigil": AGENT_SIGIL,
            })
            return

        result = app.router.route(prompt)
        status = 200 if result.get("ok") else 422
        extra = {
            "X-RateLimit-Limit": str(app.limiter.limit),
            "X-RateLimit-Remaining": str(remaining),
        }
        self._send_json(status, result, extra)

    # -- /mcp ----------------------------------------------------------------
    def _handle_mcp_post(self) -> None:
        app = self._app()
        allowed, remaining, retry_after = app.limiter.check(self._client_key())
        if not allowed:
            self._send_json(429, {
                "jsonrpc": "2.0", "id": None,
                "error": {"code": -32000,
                          "message": "rate limited: retry in {}s".format(retry_after)},
            }, {"Retry-After": str(retry_after)})
            return

        payload, error = self._read_json()
        if error:
            self._send_json(400, {"jsonrpc": "2.0", "id": None,
                                  "error": {"code": -32700, "message": error}})
            return

        response = app.mcp.handle(payload)
        if response is None:
            try:
                self.send_response(202)
                self._cors()
                self.send_header("Content-Length", "0")
                self.end_headers()
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True
            return
        self._send_json(200, response,
                        {"X-RateLimit-Remaining": str(remaining),
                         "Mcp-Session-Id": uuid.uuid4().hex})

    # -- /sse ----------------------------------------------------------------
    def _handle_sse(self) -> None:
        session_id = uuid.uuid4().hex
        channel: "queue.Queue[Any]" = queue.Queue()
        self.server.sse_sessions[session_id] = channel
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("Connection", "close")
            self.send_header("X-Accel-Buffering", "no")
            self._cors()
            self.end_headers()
            self.close_connection = True
            self._sse_write("event: endpoint\ndata: /messages?sessionId={}\n\n".format(session_id))
            while not self.server.stop_event.is_set():
                try:
                    item = channel.get(timeout=SSE_HEARTBEAT_SECONDS)
                except queue.Empty:
                    self._sse_write(": keepalive\n\n")
                    continue
                if item is None:
                    break
                self._sse_write("event: message\ndata: {}\n\n".format(
                    json.dumps(item, default=str)))
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass  # the client closed the stream; that is how an SSE session ends
        finally:
            self.server.sse_sessions.pop(session_id, None)
            try:
                self.wfile.flush()
            except Exception:
                pass  # the socket is already gone; there is nothing left to flush to

    def _sse_write(self, chunk: str) -> None:
        self.wfile.write(chunk.encode("utf-8"))
        self.wfile.flush()

    def _handle_sse_message(self, query: Dict[str, list]) -> None:
        app = self._app()
        session_id = (query.get("sessionId") or [None])[0]
        channel = self.server.sse_sessions.get(session_id or "")
        if channel is None:
            # The body was not read: close, so it is never parsed as a request.
            self.close_connection = True
            self._send_json(404, {"error": "unknown SSE session",
                                  "sessionId": session_id})
            return
        payload, error = self._read_json()
        if error:
            self._send_json(400, {"error": error})
            return
        response = app.mcp.handle(payload)
        if response is not None:
            channel.put(response)
        self._send_json(202, {"accepted": True, "sessionId": session_id})


def bind_http_server(
    app: Any,
    host: str = DEFAULT_HOST,
    port: int = 8080,
    max_attempts: int = 20,
    log: Optional[Callable[[str], None]] = None,
    token: Optional[str] = None,
    cors_origins: Optional[Iterable[str]] = None,
) -> Tuple[HoneycombHTTPServer, int, Optional[int]]:
    """Bind `port` on `host` (127.0.0.1 by default), stepping to port+1... when taken.

    `token` and `cors_origins` default to HONEYCOMB_HTTP_TOKEN and
    HONEYCOMB_CORS_ORIGINS. A non-loopback host without a token of at least
    MIN_TOKEN_LENGTH characters raises InsecureBindError before any socket opens.
    Returns (server, bound_port, requested_port_when_failover_happened).
    """
    logger = log or (lambda msg: sys.stderr.write(msg + "\n"))
    settings = http_settings()
    token = settings["token"] if token is None else token.strip()
    origins = settings["cors_origins"] if cors_origins is None else tuple(
        o for o in cors_origins if o and o != "*")
    check_bind_allowed(host, token)
    requested = int(port)
    candidate = requested
    last_error: Optional[BaseException] = None
    for _ in range(max(1, max_attempts)):
        try:
            server = HoneycombHTTPServer((host, candidate), HoneycombHandler, app=app,
                                         log=logger, token=token, cors_origins=origins)
            failover_from = requested if candidate != requested else None
            if failover_from is not None:
                logger("PORT FAILOVER: {} in use -> bound {}".format(requested, candidate))
            return server, candidate, failover_from
        except OSError as exc:
            last_error = exc
            if exc.errno in (errno.EADDRINUSE, errno.EACCES, errno.EADDRNOTAVAIL):
                logger("port {} unavailable ({}), trying {}".format(
                    candidate, exc.strerror or exc, candidate + 1))
                candidate += 1
                continue
            raise
    raise OSError(
        "no free port in range {}-{}: {}".format(
            requested, requested + max_attempts - 1, last_error))
