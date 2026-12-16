"""Write facts into Supabase public.memory_records.

Calls the public.memory_write PostgREST RPC with p_type, p_topic, p_text,
p_source and p_read_at, using the same environment keys as honeycomb.cell_log
and honeycomb.secrets:

    SUPABASE_URL
    SUPABASE_ANON_KEY

The RPC returns 'inserted', 'duplicate' or 'conflict'. A duplicate is refused
as MemoryDuplicate; the database owns the duplicate decision. Standard library
only.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

__all__ = [
    "TABLE",
    "RPC",
    "MemoryWriteError",
    "MemoryDuplicate",
    "MemoryWriter",
    "write_memory",
]

TABLE = "memory_records"
RPC = "memory_write"


class MemoryWriteError(RuntimeError):
    """A memory write failed or was refused. Never carries a key value."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        self.detail = detail
        message = "memory write failed: {}".format(code)
        if detail:
            message += " ({})".format(detail)
        super().__init__(message)


class MemoryDuplicate(MemoryWriteError):
    """A row with the same fact already exists; no second row was written."""

    def __init__(self) -> None:
        super().__init__("duplicate", "a memory row with this fact already exists")


class MemoryWriter:
    """One PostgREST caller for the public.memory_write RPC."""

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

    def _request(self, url: str, payload: Dict[str, Any]) -> Any:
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
            if exc.code == 409:
                raise MemoryDuplicate() from exc
            raise MemoryWriteError(
                "backend_error", "HTTP {}".format(exc.code)
            ) from exc
        except (urllib.error.URLError, OSError, ValueError) as exc:
            raise MemoryWriteError(
                "backend_unreachable", type(exc).__name__
            ) from exc
        if status >= 400:
            raise MemoryWriteError("backend_error", "HTTP {}".format(status))
        if not body:
            raise MemoryWriteError("bad_response", "RPC returned no result")
        try:
            return json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise MemoryWriteError("bad_response", "response was not JSON") from exc

    def write(self, fact: str, source: str) -> Dict[str, Any]:
        fact_text = str(fact).strip()
        source_text = str(source).strip()
        if not fact_text:
            raise MemoryWriteError("bad_request", "fact must not be empty")
        if not source_text:
            raise MemoryWriteError("bad_request", "source must not be empty")
        if not self.configured():
            raise MemoryWriteError(
                "not_configured", "SUPABASE_URL and SUPABASE_ANON_KEY are required"
            )

        payload = {
            "p_type": "fact",
            "p_topic": fact_text,
            "p_text": fact_text,
            "p_source": source_text,
            "p_read_at": self.clock(),
        }
        url = "{}/rest/v1/rpc/{}".format(self.url, RPC)
        answer = self._request(url, payload)
        outcome = answer.strip().lower() if isinstance(answer, str) else ""
        if outcome == "duplicate":
            raise MemoryDuplicate()
        if outcome not in ("inserted", "conflict"):
            raise MemoryWriteError("bad_response", "unexpected RPC result")
        return {
            "written": True,
            "status": outcome,
            "result": outcome,
            "table": "public." + TABLE,
            "fact": fact_text,
            "source": source_text,
        }


def write_memory(fact: str, source: str, *, writer: Optional[MemoryWriter] = None) -> Dict[str, Any]:
    """Write one fact and source, refusing a duplicate existing fact."""
    return (writer or MemoryWriter()).write(fact, source)
