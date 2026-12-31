# PURPOSE: Startup heartbeat through the public.heartbeat_write PostgREST RPC.
"""Startup heartbeat through the public.heartbeat_write PostgREST RPC.

The heartbeats table has one row per service (service is the primary key), so
the RPC upserts the row for honeycomb-mcp-server with the current start time.

Environment keys, same as honeycomb.memory:

    SUPABASE_URL
    SUPABASE_ANON_KEY

Standard library only. No key value ever enters an error message or result.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

from . import VERSION

__all__ = [
    "SERVICE",
    "RPC",
    "HeartbeatError",
    "HeartbeatWriter",
    "write_heartbeat",
    "startup_heartbeat",
]

SERVICE = "honeycomb-mcp-server"
RPC = "heartbeat_write"


class HeartbeatError(RuntimeError):
    """A heartbeat write failed or was refused. Never carries a key value."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        self.detail = detail
        message = "heartbeat write failed: {}".format(code)
        if detail:
            message += " ({})".format(detail)
        super().__init__(message)


class HeartbeatWriter:
    """PostgREST caller for the public.heartbeat_write RPC."""

    def __init__(
        self,
        url: Optional[str] = None,
        anon_key: Optional[str] = None,
        timeout: float = 10.0,
        opener: Optional[Callable[..., Any]] = None,
        clock: Optional[Callable[[], str]] = None,
    ) -> None:
        self.url = (url if url is not None else os.environ.get("SUPABASE_URL", "")).rstrip("/")
        self.anon_key = (
            anon_key if anon_key is not None
            else os.environ.get("SUPABASE_ANON_KEY", "")
        )
        self.timeout = float(timeout)
        self.opener = opener or urllib.request.urlopen
        self.clock = clock or self._utc_now

    @staticmethod
    def _utc_now() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    def configured(self) -> bool:
        return bool(self.url and self.anon_key)

    def _headers(self) -> Dict[str, str]:
        return {
            "apikey": self.anon_key,
            "authorization": "Bearer " + self.anon_key,
            "content-type": "application/json",
            "accept": "application/json",
        }

    def write(self, mode: str = "startup", started_at: Optional[str] = None) -> Dict[str, Any]:
        if not self.configured():
            raise HeartbeatError(
                "not_configured", "SUPABASE_URL and SUPABASE_ANON_KEY are required"
            )
        ts = started_at or self.clock()
        mode_text = str(mode).strip() or "startup"
        payload = {
            "p_service": SERVICE,
            "p_ts": ts,
            "p_mode": mode_text,
            "p_version": VERSION,
            "p_detail": {},
        }
        url = "{}/rest/v1/rpc/{}".format(self.url, RPC)
        request = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers=self._headers(),
        )
        try:
            with self.opener(request, timeout=self.timeout) as response:
                body = response.read()
                status = int(getattr(response, "status", 200) or 200)
        except urllib.error.HTTPError as exc:
            raise HeartbeatError(
                "backend_error", "HTTP {}".format(exc.code)
            ) from exc
        except (urllib.error.URLError, OSError, ValueError) as exc:
            raise HeartbeatError(
                "backend_unreachable", type(exc).__name__
            ) from exc
        if status >= 400:
            raise HeartbeatError("backend_error", "HTTP {}".format(status))
        if not body:
            raise HeartbeatError("bad_response", "RPC returned no result")
        try:
            result = json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise HeartbeatError("bad_response", "response was not JSON") from exc
        return {
            "written": True,
            "service": SERVICE,
            "ts": ts,
            "mode": mode_text,
            "table": "public.heartbeats",
            "result": result,
        }


def write_heartbeat(
    mode: str = "startup",
    started_at: Optional[str] = None,
    *,
    writer: Optional[HeartbeatWriter] = None,
) -> Dict[str, Any]:
    """Write one heartbeat row for honeycomb-mcp-server."""
    return (writer or HeartbeatWriter()).write(mode=mode, started_at=started_at)


def startup_heartbeat(
    mode: str = "startup",
    *,
    writer: Optional[HeartbeatWriter] = None,
    log: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    """Write the startup heartbeat; a failure is logged and never stops startup."""
    try:
        result = write_heartbeat(mode=mode, writer=writer)
    except HeartbeatError as exc:
        message = "heartbeat write failed: {}".format(exc)
        if log:
            log(message)
        return {
            "written": False,
            "service": SERVICE,
            "error": str(exc),
        }
    if log:
        log("heartbeat written: {} at {}".format(result["service"], result["ts"]))
    return result
