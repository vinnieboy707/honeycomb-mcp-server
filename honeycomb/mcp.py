# PURPOSE: Minimal MCP server: JSON-RPC 2.0 over stdio, POST /mcp and GET /sse.
"""Minimal MCP server: JSON-RPC 2.0 over stdio, POST /mcp and GET /sse.

Hand-rolled on purpose — the canon is a stdlib-first server, and the MCP wire
format is small enough that a dependency would only add an install failure mode.
"""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

from . import SERVER_NAME, VERSION
from .audit import AuditError, audit_code
from .drpc import (
    KeysClient,
    NodeCoreClient,
    StatisticsClient,
    DrpcError,
    configuration as drpc_configuration,
    overview as drpc_overview_sections,
    presence as drpc_presence,
)
from .geodesic import GeodesicError, geodesic_calculator
from .memory import (
    MemoryConflictError,
    MemoryDuplicate,
    MemorySearchError,
    MemoryWriteError,
    list_memory_conflicts,
    search_memory,
    write_memory,
)
from .scanner import ScanError, scan_directory
from .updater import perform_system_update

PROTOCOL_VERSION = "2024-11-05"


def _schema(properties: Dict[str, Any], required: Optional[List[str]] = None) -> Dict[str, Any]:
    return {
        "type": "object",
        "properties": properties,
        "required": required or [],
        "additionalProperties": True,
    }


# The advertised inputSchema is the contract, so it is enforced here: a type, an
# enum or a minimum that a tool declares is checked before the handler runs. A
# bad argument is a reported error (isError true, error_type invalid_arguments),
# never a traceback and never an empty result.
PARAM_TYPES = {
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
}


def check_arguments(tool: Dict[str, Any], arguments: Dict[str, Any]) -> List[str]:
    """Every problem with `arguments` for `tool`, as short readable messages."""
    schema = tool.get("inputSchema") or {}
    properties = schema.get("properties") or {}
    problems: List[str] = []

    for key in schema.get("required") or []:
        value = arguments.get(key)
        if value is None or (isinstance(value, str) and not value.strip()):
            problems.append("missing required argument '{}'".format(key))

    for key, value in arguments.items():
        spec = properties.get(key)
        if not isinstance(spec, dict) or value is None:
            continue
        expected = spec.get("type")
        checker = PARAM_TYPES.get(expected)
        if checker is not None and not checker(value):
            problems.append("argument '{}' must be {}".format(key, expected))
            continue
        allowed = spec.get("enum")
        if allowed and value not in allowed:
            problems.append("argument '{}' must be one of {}".format(
                key, ", ".join(str(item) for item in allowed)))
            continue
        minimum = spec.get("minimum")
        if (minimum is not None and isinstance(value, (int, float))
                and not isinstance(value, bool) and value < minimum):
            problems.append("argument '{}' must be >= {}".format(key, minimum))

    return problems


TOOLS: List[Dict[str, Any]] = [
    {
        "name": "honeycomb_status",
        "description": "Live telemetry for this Honeycomb server: pid, port, uptime, cell counts, vault stats, rate limiter.",
        "inputSchema": _schema({}),
    },
    {
        "name": "scan_directory",
        "description": "Real os.scandir walk of a directory: file count, directory count, total bytes, extension histogram, largest files and the file list.",
        "inputSchema": _schema({
            "path": {"type": "string", "description": "Directory to scan (default '.')"},
            "max_files": {"type": "integer", "minimum": 1,
                          "description": "Cap on listed paths (default 2000)"},
            "max_depth": {"type": "integer", "minimum": 0,
                          "description": "Recursion depth (default 6)"},
            "include_hidden": {"type": "boolean", "description": "Include dotfiles (default false)"},
        }),
    },
    {
        "name": "audit_code",
        "description": "Real AST audit of Python sources under a path. Returns rule findings with file:line and a computed risk score.",
        "inputSchema": _schema({
            "path": {"type": "string", "description": "File or directory to audit (default '.')"},
            "max_files": {"type": "integer", "minimum": 1,
                          "description": "Cap on files parsed (default 400)"},
        }),
    },
    {
        "name": "perform_system_update",
        "description": "Real self-update: git fetch and fast-forward in the checkout that runs this server. Refuses honestly when there is no git tree.",
        "inputSchema": _schema({
            "path": {"type": "string", "description": "Checkout root (default: this server's directory)"},
            "fetch": {"type": "boolean", "description": "Run git fetch first (default true)"},
        }),
    },
    {
        "name": "list_honeycomb_cells",
        "description": "The 21-cell registry as persisted rows: name, title, status and notes for each cell.",
        "inputSchema": _schema({}),
    },
    {
        "name": "register_honeycomb_cell",
        "description": "CELL OMEGA hot-swap: register a new cell or update an existing cell's title/status/notes. Persisted in SQLite.",
        "inputSchema": _schema({
            "name": {"type": "string", "description": "Cell name, e.g. 'CELL SIGMA'"},
            "title": {"type": "string", "description": "Cell title"},
            "status": {"type": "string", "description": "operational | declared | degraded | ..."},
            "notes": {"type": "string", "description": "Free-text notes for this cell"},
        }, ["name"]),
    },
    {
        "name": "remove_honeycomb_cell",
        "description": "Retire a cell from the registry.",
        "inputSchema": _schema({
            "name": {"type": "string", "description": "Cell name to remove"},
        }, ["name"]),
    },
    {
        "name": "vault_store",
        "description": "Write a key/value into the persistent SQLite vault (WAL, timeout 10).",
        "inputSchema": _schema({
            "key": {"type": "string"},
            "value": {"type": "string"},
        }, ["key", "value"]),
    },
    {
        "name": "vault_recall",
        "description": "Read one key from the vault, or list all keys when no key is given.",
        "inputSchema": _schema({"key": {"type": "string"}}),
    },
    {
        "name": "plan_steps_ahead",
        "description": "Build and persist the ten-steps-ahead plan for a goal, grounded in live system state.",
        "inputSchema": _schema({
            "goal": {"type": "string", "description": "What the plan is for"},
        }),
    },
    {
        "name": "geodesic_calculator",
        "description": "Geodesic and perspective math: haversine sphere distance, WGS84 Vincenty inverse distance/bearings, and pinhole perspective projection.",
        "inputSchema": _schema({
            "mode": {"type": "string", "enum": ["wgs84", "sphere", "compare", "perspective"]},
            "lat1": {"type": "number"}, "lon1": {"type": "number"},
            "lat2": {"type": "number"}, "lon2": {"type": "number"},
            "size_m": {"type": "number"}, "distance_m": {"type": "number"},
            "image_width_px": {"type": "integer"},
            "horizontal_fov_deg": {"type": "number"},
        }),
    },
    {
        "name": "execute_prompt",
        "description": "The real-execution router: maps a natural-language prompt to a real operation (scan, audit, update, cells, memory, plan, geodesic, status). Refuses unimplemented capabilities explicitly.",
        "inputSchema": _schema({
            "prompt": {"type": "string", "description": "Natural-language command"},
        }, ["prompt"]),
    },
    {
        "name": "chat_history",
        "description": "Recent executions recorded in the vault.",
        "inputSchema": _schema({"limit": {"type": "integer", "minimum": 1}}),
    },
    {
        "name": "drpc_status",
        "description": "Which of the three dRPC / NodeCloud clients (Statistics, Keys, NodeCore) have a token set. Reports presence only, never the token value.",
        "inputSchema": _schema({}),
    },
    {
        "name": "drpc_statistics",
        "description": "Statistics API: real balance and usage rows (requests, compute units, by network, by key, by method) for hour, day, week or month.",
        "inputSchema": _schema({
            "range": {"type": "string", "enum": ["hour", "day", "week", "month"],
                      "description": "Time range (default day)"},
        }),
    },
    {
        "name": "drpc_keys",
        "description": "Keys API: the dRPC keys on the account with their limits and status. Key values are masked.",
        "inputSchema": _schema({}),
    },
    {
        "name": "drpc_nodecore",
        "description": "NodeCore API: check the owner record, or list the NodeCore-managed keys for that owner. Key values are masked.",
        "inputSchema": _schema({
            "action": {"type": "string", "enum": ["keys", "owner"],
                       "description": "keys (default) or owner"},
            "owner_id": {"type": "string", "description": "Owner id; defaults to DRPC_NODECORE_OWNER_ID"},
        }),
    },
    {
        "name": "drpc_overview",
        "description": "All three dRPC APIs in one call: statistics, keys and NodeCore keys. A section with no credential is reported, not attempted. Three requests at most.",
        "inputSchema": _schema({
            "range": {"type": "string", "enum": ["hour", "day", "week", "month"],
                      "description": "Statistics range (default day)"},
        }),
    },
    {
        "name": "drpc_prometheus",
        "description": "Statistics API in Prometheus text form: line count and the drpc_client_ samples for the last 24 hours.",
        "inputSchema": _schema({}),
    },
    {
        "name": "honeycomb_env",
        "description": "Which env file was loaded, its key names and its file mode, plus which dRPC credentials are present. Never returns a value.",
        "inputSchema": _schema({}),
    },
    {
        "name": "memory_write",
        "description": "Write one fact and its source to Supabase public.memory_records. Refuses to write when the same fact already exists.",
        "inputSchema": _schema({
            "fact": {"type": "string", "description": "The fact text to remember"},
            "source": {"type": "string", "description": "Where the fact came from"},
        }, ["fact", "source"]),
    },
    {
        "name": "memory_search",
        "description": "Search Supabase public.memory_records through the memory_search RPC and return matching rows as plain text.",
        "inputSchema": _schema({
            "query": {"type": "string", "description": "Text to search for in memory topic or fact text"},
            "limit": {"type": "integer", "minimum": 1,
                      "description": "Maximum rows to return (default 10, RPC caps at 50)"},
        }, ["query"]),
    },
    {
        "name": "memory_conflicts",
        "description": "List conflict rows in Supabase public.memory_records through the memory_conflicts RPC as plain text.",
        "inputSchema": _schema({}),
    },
]


class McpError(Exception):
    def __init__(self, code: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class McpServer:
    def __init__(self, app: Any) -> None:
        self.app = app
        self.tools = {t["name"]: t for t in TOOLS}

    # -- JSON-RPC ------------------------------------------------------------
    def handle_line(self, line: str) -> Optional[str]:
        line = (line or "").strip()
        if not line:
            return None
        try:
            message = json.loads(line)
        except json.JSONDecodeError as exc:
            return json.dumps(self._error(None, -32700, "parse error: {}".format(exc)))
        response = self.handle(message)
        if response is None:
            return None
        return json.dumps(response)

    def handle(self, message: Any) -> Optional[Dict[str, Any]]:
        if isinstance(message, list):
            if not message:
                return self._error(None, -32600, "empty batch")
            responses = [r for r in (self.handle(m) for m in message) if r is not None]
            return {"jsonrpc": "2.0", "id": None, "result": responses} if not responses else responses  # type: ignore[return-value]
        if not isinstance(message, dict):
            return self._error(None, -32600, "invalid request: expected an object")

        msg_id = message.get("id")
        method = message.get("method")
        params = message.get("params") or {}
        is_notification = "id" not in message

        if not isinstance(method, str):
            return None if is_notification else self._error(msg_id, -32600, "missing method")

        try:
            result = self._dispatch(method, params)
        except McpError as exc:
            return None if is_notification else self._error(msg_id, exc.code, exc.message)
        except Exception as exc:  # report, never crash the transport
            return None if is_notification else self._error(
                msg_id, -32603, "internal error: {}: {}".format(type(exc).__name__, exc))
        if is_notification:
            return None
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    def _dispatch(self, method: str, params: Dict[str, Any]) -> Any:
        if method == "initialize":
            return {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"listChanged": False},
                    "prompts": {"listChanged": False},
                },
                "serverInfo": {"name": SERVER_NAME, "version": VERSION},
                "instructions": (
                    "Honeycomb Cloud MCP Cluster Server v{} — real execution only. "
                    "scan_directory and audit_code return measurements from this host; "
                    "execute_prompt routes natural language to those tools and refuses "
                    "anything not implemented rather than returning mock data.".format(VERSION)
                ),
            }
        if method in ("notifications/initialized", "initialized"):
            return {}
        if method == "ping":
            return {}
        if method == "tools/list":
            return {"tools": TOOLS}
        if method == "tools/call":
            name = params.get("name")
            if not name:
                raise McpError(-32602, "tools/call requires a name")
            if name not in self.tools:
                raise McpError(-32602, "unknown tool: {}".format(name))
            arguments = params.get("arguments") or {}
            if not isinstance(arguments, dict):
                raise McpError(-32602, "arguments must be an object")
            return self.call_tool(name, arguments)
        if method == "resources/list":
            return {"resources": []}
        if method == "prompts/list":
            return {"prompts": []}
        if method == "logging/setLevel":
            return {}
        raise McpError(-32601, "method not found: {}".format(method))

    @staticmethod
    def _error(msg_id: Any, code: int, message: str) -> Dict[str, Any]:
        return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": message}}

    # -- tools ---------------------------------------------------------------
    @staticmethod
    def _text(payload: Any, is_error: bool = False) -> Dict[str, Any]:
        return {
            "content": [{"type": "text", "text": json.dumps(payload, indent=2, default=str)}],
            "isError": bool(is_error),
        }

    def call_tool(self, name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        tool = self.tools.get(name)
        if tool is None:
            raise McpError(-32602, "unknown tool: {}".format(name))
        if not isinstance(args, dict):
            raise McpError(-32602, "arguments must be an object")
        problems = check_arguments(tool, args)
        if problems:
            return self._text({
                "error": "invalid arguments for {}: {}".format(name, "; ".join(problems)),
                "error_type": "invalid_arguments",
                "tool": name,
            }, True)
        try:
            if name == "honeycomb_status":
                return self._text(self.app.router.route("status")["result"])
            if name == "scan_directory":
                return self._text(scan_directory(
                    args.get("path", "."),
                    max_files=int(args.get("max_files", 2000)),
                    max_depth=int(args.get("max_depth", 6)),
                    include_hidden=bool(args.get("include_hidden", False)),
                ))
            if name == "audit_code":
                return self._text(audit_code(
                    args.get("path", "."), max_files=int(args.get("max_files", 400))))
            if name == "perform_system_update":
                updated = perform_system_update(
                    args.get("path") or getattr(self.app, "update_root", os.getcwd()),
                    fetch=bool(args.get("fetch", True)),
                )
                # A refused update reports ok False in the payload; the call is
                # an error too, so a client that only reads isError still sees it.
                return self._text(updated, is_error=not updated.get("ok", False))
            if name == "list_honeycomb_cells":
                return self._text(self.app.cells.summary())
            if name == "register_honeycomb_cell":
                return self._text(self.app.cells.register(
                    name=args["name"], title=args.get("title") or "",
                    status=args.get("status") or "operational",
                    notes=args.get("notes") or "",
                ))
            if name == "remove_honeycomb_cell":
                return self._text(self.app.cells.remove(args["name"]))
            if name == "vault_store":
                return self._text(self.app.vault.remember(args["key"], args["value"]))
            if name == "vault_recall":
                key = (args.get("key") or "").strip()
                if not key:
                    return self._text({"keys": self.app.vault.list_memory(200)})
                found = self.app.vault.recall(key)
                if found is None:
                    return self._text({"key": key, "found": False}, is_error=True)
                return self._text(found)
            if name == "plan_steps_ahead":
                from .router import build_plan
                goal = args.get("goal") or "10 steps ahead"
                steps = build_plan(self.app, goal)
                return self._text(self.app.vault.save_plan(goal, steps))
            if name == "geodesic_calculator":
                mode = args.get("mode", "wgs84")
                kwargs = {k: v for k, v in args.items() if k != "mode"}
                return self._text(geodesic_calculator(mode, **kwargs))
            if name == "execute_prompt":
                payload = self.app.router.route(args["prompt"])
                return self._text(payload, is_error=not payload.get("ok"))
            if name == "chat_history":
                limit = int(args.get("limit", 20))
                return self._text({"rows": self.app.vault.recent_chat(limit),
                                   "total": self.app.vault.chat_count()})
            if name == "drpc_status":
                return self._text(drpc_configuration())
            if name == "drpc_statistics":
                return self._text(StatisticsClient().summary(args.get("range", "day")))
            if name == "drpc_keys":
                return self._text(KeysClient().list_keys())
            if name == "drpc_nodecore":
                client = NodeCoreClient()
                owner = args.get("owner_id") or None
                action = (args.get("action") or "keys").strip().lower()
                if action == "owner":
                    return self._text(client.owner(owner))
                return self._text(client.keys(owner))
            if name == "drpc_overview":
                overview = drpc_overview_sections(args.get("range", "day"))
                return self._text(overview, is_error=not overview.get("ok", False))
            if name == "drpc_prometheus":
                return self._text(StatisticsClient().prometheus())
            if name == "honeycomb_env":
                return self._text({
                    "env_file": getattr(self.app, "env_report", None),
                    "env_file_var": "HONEYCOMB_ENV_FILE",
                    "drpc": drpc_configuration(),
                    "present": drpc_presence(),
                    "note": "variable names and booleans only; no value is returned",
                })
            if name == "memory_write":
                try:
                    return self._text(write_memory(args["fact"], args["source"]))
                except MemoryDuplicate as exc:
                    return self._text({
                        "error": str(exc),
                        "error_type": "MemoryDuplicate",
                        "written": False,
                        "duplicate": True,
                        "status": "duplicate",
                        "result": "duplicate",
                    }, True)
            if name == "memory_search":
                return self._text(search_memory(
                    args["query"], int(args.get("limit", 10))))
            if name == "memory_conflicts":
                return self._text(list_memory_conflicts())
            raise McpError(-32602, "unknown tool: {}".format(name))
        except McpError:
            raise
        except KeyError as exc:
            return self._text({"error": "missing required argument: {}".format(exc)}, True)
        except (ScanError, AuditError, GeodesicError, DrpcError, MemoryWriteError,
                MemorySearchError, MemoryConflictError, ValueError, OSError) as exc:
            return self._text({"error": str(exc), "error_type": type(exc).__name__}, True)
