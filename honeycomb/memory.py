"""Write facts into Supabase public.memory_records.

Uses the same PostgREST pattern and environment keys as honeycomb.cell_log
and honeycomb.secrets:

    SUPABASE_URL
    SUPABASE_ANON_KEY

A write is refused before the insert when the fact already exists. The table's
unique constraints also make a concurrent duplicate fail closed (HTTP 409 is
reported as MemoryDuplicate). Standard library only.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

__all__ = [
    "TABLE",
    "MemoryWriteError",
    "MemoryDuplicate",
    "MemoryWriter",
    "write_memory",
]

TABLE = "memory_records"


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
    """One PostgREST writer for public.memory_records."""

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

    def _headers(self, prefer: Optional[str] = None) -> Dict[str, str]:
        headers = {
            "apikey": self.anon_key,
            "authorization": "Bearer " + self.anon_key,
            "content-type": "application/json",
            "accept": "application/json",
        }
        if prefer:
            headers["prefer"] = prefer
        return headers

    def _request(
        self,
        method: str,
        url: str,
        payload: Optional[Dict[str, Any]] = None,
        prefer: Optional[str] = None,
    ) -> Any:
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=data,
            method=method,
            headers=self._headers(prefer),
        )
        try:
            with self.opener(request, timeout=self.timeout) as response:
                body = response.read()
                status = int(getattr(response, "status", 200) or 200)
        except urllib.error.HTTPError as exc:
            if method == "POST" and exc.code == 409:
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
            return None
        try:
            return json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise MemoryWriteError("bad_response", "response was not JSON") from exc

    def _existing(self, fact: str) -> Any:
        query = urllib.parse.urlencode({
            "select": "id,source",
            "text": "eq." + fact,
            "limit": "1",
        })
        url = "{}/rest/v1/{}?{}".format(self.url, TABLE, query)
        return self._request("GET", url)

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

        existing = self._existing(fact_text)
        if existing is None or not isinstance(existing, list):
            raise MemoryWriteError("bad_response", "duplicate lookup returned no row list")
        if existing:
            raise MemoryDuplicate()

        row: Dict[str, Any] = {
            "type": "fact",
            "topic": fact_text,
            "text": fact_text,
            "source": source_text,
            "read_at": self.clock(),
            "status": "active",
            "links": [],
        }
        url = "{}/rest/v1/{}".format(self.url, TABLE)
        inserted = self._request(
            "POST", url, payload=row, prefer="return=representation"
        )
        if isinstance(inserted, dict):
            inserted = [inserted]
        if not isinstance(inserted, list) or not inserted:
            raise MemoryWriteError("bad_response", "insert returned no row")
        written = inserted[0]
        if not isinstance(written, dict):
            raise MemoryWriteError("bad_response", "insert returned a non-object row")
        return {
            "written": True,
            "table": "public." + TABLE,
            "row": written,
        }


def write_memory(fact: str, source: str, *, writer: Optional[MemoryWriter] = None) -> Dict[str, Any]:
    """Write one fact and source, refusing a duplicate existing fact."""
    return (writer or MemoryWriter()).write(fact, source)
