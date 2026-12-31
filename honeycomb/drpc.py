# PURPOSE: Read-only clients for the three dRPC / NodeCloud APIs.
"""Read-only clients for the three dRPC / NodeCloud APIs.

Tokens live in the dashboard at drpc.org -> Dashboard -> Settings -> API Tokens:
one for the Statistics API, one for the Keys API, one for NodeCore.

  * Statistics API  GET https://drpc.org/api/metrics/json?range=day
                    header  Authorization: Bearer <Statistics token>
                    also  GET https://drpc.org/api/metrics/prom  (last 24 h)
  * Keys API        GET https://drpc.org/api/team/keys/list
                    header  Authorization: Bearer <Keys token>
  * NodeCore API    GET https://nodecore.drpc.org/nodecore/owners/<owner_id>
                    GET https://nodecore.drpc.org/nodecore/owners/<owner_id>/keys
                    header  X-Api-Token: <NodeCore token>

Sources, read 2026-12-13:
  drpc.org/docs/web-api/overview
  github.com/drpcorg/nodecore/blob/main/internal/integration/drpc/drpc_http.go

Everything here is read-only: this module creates no key, sends no transaction,
uploads no stats and spends nothing. Tokens are read from the environment and are
never printed, logged or written to the vault:

    DRPC_STATISTICS_TOKEN     Statistics API token
    DRPC_KEYS_TOKEN           Keys API token
    DRPC_NODECORE_TOKEN       NodeCore API token
    DRPC_NODECORE_OWNER_ID    NodeCore owner id (the team that owns the keys)

All three endpoints allow 10 requests per minute (drpc.org/docs/web-api/overview),
so a caller must not loop over them.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE_URL = "https://drpc.org"
NODECORE_BASE_URL = "https://nodecore.drpc.org"

STATISTICS_PATH = "/api/metrics/json"
STATISTICS_PROM_PATH = "/api/metrics/prom"
KEYS_PATH = "/api/team/keys/list"
NODECORE_OWNER_PATH = "/nodecore/owners/{}"
NODECORE_KEYS_PATH = "/nodecore/owners/{}/keys"

STATISTICS_RANGES = ("hour", "day", "week", "month")
RATE_LIMIT_PER_MINUTE = 10
DEFAULT_TIMEOUT = 20.0
MAX_ERROR_BODY = 300

ENV_STATISTICS = "DRPC_STATISTICS_TOKEN"
ENV_KEYS = "DRPC_KEYS_TOKEN"
ENV_NODECORE = "DRPC_NODECORE_TOKEN"
ENV_OWNER = "DRPC_NODECORE_OWNER_ID"

NOT_CONFIGURED_TOKEN = (
    "NOT CONFIGURED: {} is not set. Create or copy the token in the dRPC "
    "dashboard (Settings -> API Tokens) and export it on the host that runs "
    "this server; nothing was requested."
)


class DrpcError(RuntimeError):
    """A dRPC call that did not return a usable answer."""

    def __init__(self, message: str, endpoint: str = "", status: Optional[int] = None) -> None:
        super().__init__(message)
        self.endpoint = endpoint
        self.status = status


class DrpcConfigError(DrpcError):
    """A credential or owner id is missing, so no request was made."""


def mask_secret(value: Any) -> Any:
    """Show that a secret exists without showing the secret."""
    if not isinstance(value, str) or not value:
        return value
    if len(value) <= 8:
        return "****"
    return "****" + value[-4:]


# A key whose name says it holds a credential is masked at any depth, so an API
# answer this code does not model cannot print a secret by accident.
SECRET_FIELD_NAMES = ("api_key", "client_key", "token", "secret", "password",
                      "authorization", "private_key")


def _is_secret_field(name: Any) -> bool:
    lowered = str(name).strip().lower()
    return (lowered in SECRET_FIELD_NAMES
            or lowered.endswith("_token")
            or lowered.endswith("_secret")
            or lowered.endswith("_api_key"))


def redact_tree(value: Any) -> Any:
    """Copy `value`, masking every credential-shaped string in it."""
    if isinstance(value, dict):
        out: Dict[str, Any] = {}
        for key, item in value.items():
            if isinstance(item, str) and item and _is_secret_field(key):
                out[key] = mask_secret(item)
            else:
                out[key] = redact_tree(item)
        return out
    if isinstance(value, list):
        return [redact_tree(item) for item in value]
    return value


def _number(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _iso_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def token_from_env(name: str) -> Optional[str]:
    value = (os.environ.get(name) or "").strip()
    return value or None


class _JsonClient:
    """One bearer-or-header token, one base URL, no retries."""

    def __init__(
        self,
        base_url: str,
        token: Optional[str],
        token_env: str,
        header: str,
        header_prefix: str = "",
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.token_env = token_env
        self._token = (token or "").strip() or None
        self.header = header
        self.header_prefix = header_prefix
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        return self._token is not None

    def _require_token(self) -> str:
        if not self._token:
            raise DrpcConfigError(NOT_CONFIGURED_TOKEN.format(self.token_env), self.base_url)
        return self._token

    def get(self, path: str, params: Optional[Dict[str, Any]] = None) -> str:
        token = self._require_token()
        url = self.base_url + path
        if params:
            url += "?" + urlencode(params)
        headers = {
            "Accept": "application/json",
            self.header: (self.header_prefix + token).strip(),
            "User-Agent": "honeycomb-drpc-client",
        }
        request = Request(url, headers=headers, method="GET")
        try:
            with urlopen(request, timeout=self.timeout) as response:
                return response.read().decode("utf-8", errors="replace")
        except HTTPError as exc:
            body = ""
            try:
                body = exc.read().decode("utf-8", errors="replace")[:MAX_ERROR_BODY]
            except Exception:
                body = ""
            raise DrpcError(
                "{} returned HTTP {}{}".format(
                    path, exc.code, ": " + body.strip() if body.strip() else ""),
                url, exc.code,
            ) from None
        except URLError as exc:
            raise DrpcError(
                "{} could not be reached: {}".format(path, exc.reason), url) from None
        except OSError as exc:
            raise DrpcError("{} failed: {}".format(path, exc), url) from None

    def get_json(self, path: str, params: Optional[Dict[str, Any]] = None) -> Any:
        text = self.get(path, params)
        try:
            return json.loads(text)
        except json.JSONDecodeError as exc:
            raise DrpcError(
                "{} did not return JSON: {}".format(path, str(exc)),
                self.base_url + path) from None


class StatisticsClient(_JsonClient):
    """Statistics API: balance and usage rows for the account."""

    def __init__(self, token: Optional[str] = None, base_url: str = BASE_URL,
                 timeout: float = DEFAULT_TIMEOUT) -> None:
        super().__init__(base_url, token if token is not None else token_from_env(ENV_STATISTICS),
                         ENV_STATISTICS, "Authorization", "Bearer ", timeout)

    def raw(self, range_: str = "day") -> Dict[str, Any]:
        rng = (range_ or "day").strip().lower()
        if rng not in STATISTICS_RANGES:
            raise DrpcConfigError(
                "range must be one of {}, not {!r}".format(", ".join(STATISTICS_RANGES), range_),
                self.base_url + STATISTICS_PATH)
        data = self.get_json(STATISTICS_PATH, {"range": rng})
        if not isinstance(data, dict):
            raise DrpcError("metrics/json returned {} not an object".format(type(data).__name__),
                            self.base_url + STATISTICS_PATH)
        return data

    def summary(self, range_: str = "day") -> Dict[str, Any]:
        """Balance plus totals, grouped by network and by client key."""
        data = self.raw(range_)
        rows: List[Dict[str, Any]] = [r for r in (data.get("data") or []) if isinstance(r, dict)]
        requests = int(sum(_number(r.get("request_count")) for r in rows))
        cu = sum(_number(r.get("cu")) for r in rows)

        def group(field: str) -> Dict[str, Dict[str, float]]:
            out: Dict[str, Dict[str, float]] = {}
            for row in rows:
                name = str(row.get(field) or "unknown")
                bucket = out.setdefault(name, {"requests": 0, "cu": 0.0})
                bucket["requests"] += int(_number(row.get("request_count")))
                bucket["cu"] += _number(row.get("cu"))
            for bucket in out.values():
                bucket["cu"] = round(bucket["cu"], 6)
            return dict(sorted(out.items(), key=lambda kv: kv[1]["requests"], reverse=True))

        return {
            "api": "statistics",
            "endpoint": self.base_url + STATISTICS_PATH,
            "range": (range_ or "day").strip().lower(),
            "balance": data.get("balance"),
            "rows": len(rows),
            "requests": requests,
            "cu": round(cu, 6),
            "by_network": group("network"),
            "by_key": {mask_secret(k): v for k, v in group("client_key").items()},
            "by_method": group("method"),
            "fetched_at": _iso_now(),
            "source": "drpc.org Statistics API (metrics/json)",
        }

    def prometheus(self) -> Dict[str, Any]:
        """The last-24-hours Prometheus text, line count and a few named samples."""
        text = self.get(STATISTICS_PROM_PATH)
        samples: Dict[str, float] = {}
        for line in text.splitlines():
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            if len(parts) >= 2 and parts[0].startswith("drpc_client_"):
                try:
                    samples.setdefault(parts[0], float(parts[1]))
                except ValueError:
                    continue
        return {
            "api": "statistics",
            "endpoint": self.base_url + STATISTICS_PROM_PATH,
            "range": "last day",
            "lines": len(text.splitlines()),
            "samples": dict(sorted(samples.items())),
            "fetched_at": _iso_now(),
        }


class KeysClient(_JsonClient):
    """Keys API: the dRPC keys on this account, with key values redacted."""

    def __init__(self, token: Optional[str] = None, base_url: str = BASE_URL,
                 timeout: float = DEFAULT_TIMEOUT) -> None:
        super().__init__(base_url, token if token is not None else token_from_env(ENV_KEYS),
                         ENV_KEYS, "Authorization", "Bearer ", timeout)

    def raw(self) -> List[Dict[str, Any]]:
        data = self.get_json(KEYS_PATH)
        if isinstance(data, dict):
            for key in ("keys", "data", "items"):
                if isinstance(data.get(key), list):
                    data = data[key]
                    break
        if not isinstance(data, list):
            raise DrpcError("team/keys/list returned {} not a list".format(type(data).__name__),
                            self.base_url + KEYS_PATH)
        return [row for row in data if isinstance(row, dict)]

    @staticmethod
    def redact(entry: Dict[str, Any]) -> Dict[str, Any]:
        row = dict(entry)
        key = row.get("key")
        if isinstance(key, dict):
            key = dict(key)
            if "api_key" in key:
                key["api_key"] = mask_secret(key.get("api_key"))
            row["key"] = key
        if "api_key" in row:
            row["api_key"] = mask_secret(row.get("api_key"))
        return row

    def list_keys(self) -> Dict[str, Any]:
        rows = [self.redact(row) for row in self.raw()]
        return {
            "api": "keys",
            "endpoint": self.base_url + KEYS_PATH,
            "key_count": len(rows),
            "enabled": sum(1 for r in rows
                           if isinstance(r.get("key"), dict) and r["key"].get("status") is True),
            "cu_spent_today": round(sum(_number(r.get("cu_spent_today")) for r in rows), 6),
            "keys": rows,
            "redaction": "api_key values are masked; the key value is never returned here",
            "fetched_at": _iso_now(),
            "source": "drpc.org Keys API (team/keys/list)",
        }


class NodeCoreClient(_JsonClient):
    """NodeCore API: owner check and the owner's NodeCore-managed keys."""

    def __init__(self, token: Optional[str] = None, owner_id: Optional[str] = None,
                 base_url: str = NODECORE_BASE_URL, timeout: float = DEFAULT_TIMEOUT) -> None:
        super().__init__(base_url, token if token is not None else token_from_env(ENV_NODECORE),
                         ENV_NODECORE, "X-Api-Token", "", timeout)
        self.owner_id = (owner_id if owner_id is not None else token_from_env(ENV_OWNER)) or ""

    def _owner(self, owner_id: Optional[str]) -> str:
        owner = (owner_id or self.owner_id or "").strip()
        if not owner:
            raise DrpcConfigError(
                "NOT CONFIGURED: {} is not set and no owner_id was given. The owner id "
                "is shown in the NodeCore quickstart in the dRPC dashboard; nothing was "
                "requested.".format(ENV_OWNER),
                self.base_url)
        return owner

    def owner(self, owner_id: Optional[str] = None) -> Dict[str, Any]:
        owner = self._owner(owner_id)
        payload = self.get_json(NODECORE_OWNER_PATH.format(owner))
        return {
            "api": "nodecore",
            "endpoint": self.base_url + NODECORE_OWNER_PATH.format(owner),
            "owner_id": owner,
            "owner": redact_tree(payload),
            "redaction": "credential-shaped fields are masked; no token value is returned",
            "fetched_at": _iso_now(),
        }

    def keys(self, owner_id: Optional[str] = None) -> Dict[str, Any]:
        owner = self._owner(owner_id)
        data = self.get_json(NODECORE_KEYS_PATH.format(owner))
        rows = data if isinstance(data, list) else []
        redacted: List[Dict[str, Any]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            redacted.append(redact_tree(row))
        return {
            "api": "nodecore",
            "endpoint": self.base_url + NODECORE_KEYS_PATH.format(owner),
            "owner_id": owner,
            "key_count": len(redacted),
            "keys": redacted,
            "redaction": "api_key values are masked; the key value is never returned here",
            "fetched_at": _iso_now(),
            "source": "NodeCore integration API (nodecore/owners/<id>/keys)",
        }


def clients() -> Dict[str, Any]:
    return {
        "statistics": StatisticsClient(),
        "keys": KeysClient(),
        "nodecore": NodeCoreClient(),
    }


def presence() -> Dict[str, bool]:
    """Which credentials exist right now. Booleans only, never values."""
    return {
        "statistics": bool(token_from_env(ENV_STATISTICS)),
        "keys": bool(token_from_env(ENV_KEYS)),
        "nodecore": bool(token_from_env(ENV_NODECORE)),
        "owner_id": bool(token_from_env(ENV_OWNER)),
    }


def overview(
    range_: str = "day",
    statistics: Optional[StatisticsClient] = None,
    keys: Optional[KeysClient] = None,
    nodecore: Optional[NodeCoreClient] = None,
) -> Dict[str, Any]:
    """All three APIs in one call. Each section fails alone, never the whole.

    Three requests at most, inside the 10 requests per minute budget. A client
    with no credential is reported, not attempted.
    """
    stats = statistics or StatisticsClient()
    keys_client = keys or KeysClient()
    node_client = nodecore or NodeCoreClient()
    sections: Dict[str, Any] = {}
    errors: Dict[str, Any] = {}
    attempted = 0

    plan = (
        ("statistics", stats, lambda: stats.summary(range_)),
        ("keys", keys_client, keys_client.list_keys),
        ("nodecore", node_client, node_client.keys),
    )
    for name, client, call in plan:
        if not client.configured:
            errors[name] = {"error": "NOT CONFIGURED: {} is not set".format(client.token_env),
                            "error_type": "DrpcConfigError"}
            continue
        attempted += 1
        try:
            sections[name] = call()
        except DrpcError as exc:
            errors[name] = {"error": str(exc), "error_type": type(exc).__name__}

    owners = len(sections) + len(errors)
    return {
        "api": "overview",
        "range": (range_ or "day").strip().lower(),
        "ok": not errors,
        "sections": sections,
        "errors": errors,
        "requests_attempted": attempted,
        "sections_ok": len(sections),
        "sections_total": owners,
        "rate_limit_per_minute": RATE_LIMIT_PER_MINUTE,
        "credentials": presence(),
        "mode": "read-only: no key creation, no spend, no stats upload",
        "fetched_at": _iso_now(),
    }


def configuration() -> Dict[str, Any]:
    """Which clients have what they need. Reports presence, never values."""
    stats, keys, nodecore = StatisticsClient(), KeysClient(), NodeCoreClient()
    return {
        "statistics": {"token_env": ENV_STATISTICS, "token_set": stats.configured,
                       "endpoint": BASE_URL + STATISTICS_PATH},
        "keys": {"token_env": ENV_KEYS, "token_set": keys.configured,
                 "endpoint": BASE_URL + KEYS_PATH},
        "nodecore": {"token_env": ENV_NODECORE, "token_set": nodecore.configured,
                     "owner_id_env": ENV_OWNER, "owner_id_set": bool(nodecore.owner_id),
                     "endpoint": NODECORE_BASE_URL + NODECORE_KEYS_PATH.format("<owner_id>")},
        "configured": presence(),
        "rate_limit_per_minute": RATE_LIMIT_PER_MINUTE,
        "mode": "read-only: no key creation, no spend, no stats upload",
    }
