#!/usr/bin/env python3
"""Honeycomb Cloud MCP Cluster Server — v22.0.0-real-execution.

Launch (mind state §3):

    python3 honeycomb_mcp_server.py --hybrid 8080
    # http://127.0.0.1:8080/ui

Transports served by that one command:

    stdio          JSON-RPC on stdin/stdout for local agent clients
    POST /mcp      MCP over HTTP (JSON-RPC 2.0)
    GET  /sse      MCP SSE transport (POST /messages?sessionId=...)
    POST /chat     real-execution prompt router
    GET  /ui       Google-CLI web terminal

Architect: Vinny (Founder & CTO / vinnieboy707).
Standard library only — no pip install is required to start it.
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import socket
import sys
import threading
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from honeycomb import (  # noqa: E402
    AGENT_SIGIL,
    ARCHITECT,
    CELL_COUNT,
    DEFAULT_PORT,
    PROMPT_USER_HOST,
    RUNBOOK_VERSION,
    SERVER_NAME,
    VERSION,
)
from honeycomb.app import HoneycombApp  # noqa: E402
from honeycomb.drpc import configuration as drpc_configuration  # noqa: E402
from honeycomb.drpc import presence as drpc_presence  # noqa: E402
from honeycomb.envfile import (  # noqa: E402
    ENV_FILE_VAR,
    describe as describe_env,
    ensure_env_file,
    load_env_file,
)
from honeycomb.heartbeat import startup_heartbeat  # noqa: E402
from honeycomb.httpd import DEFAULT_HOST as DEFAULT_HTTP_HOST  # noqa: E402
from honeycomb.httpd import InsecureBindError, bind_http_server, http_settings  # noqa: E402

RULE = "=" * 74


def harden_streams() -> None:
    """Runbook §3: UnicodeEncodeError (cp1252) -> force utf-8 on stdout/stderr."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        except (AttributeError, ValueError, OSError):
            pass  # a stream that cannot be reconfigured keeps its own encoding
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")


def lan_addresses() -> list:
    """This machine's non-loopback IPv4 addresses, for the LAN line of the banner."""
    addresses = set()
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.settimeout(0.2)
        probe.connect(("192.0.2.1", 9))  # TEST-NET-1: no packet is sent
        addresses.add(probe.getsockname()[0])
    except OSError:
        pass  # no route out: the LAN list just stays shorter
    finally:
        probe.close()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                addresses.add(ip)
    except OSError:
        pass  # hostname does not resolve: the LAN list just stays shorter
    return sorted(addresses)


def print_banner(app: HoneycombApp, bound_port: int, requested_port: int,
                 failover_from, stdio_active: bool, host: str) -> None:
    """Print the startup banner: routes, bind, auth and CORS state (never a token value)."""
    vault = app.vault.stats()
    present = drpc_presence()
    out = sys.stderr
    out.write("\n{}\n".format(RULE))
    out.write(" HONEYCOMB CLOUD MCP CLUSTER SERVER   v{}\n".format(VERSION))
    out.write(" Architect: {}\n".format(ARCHITECT))
    out.write(" Runbook  : {}\n".format(RUNBOOK_VERSION))
    out.write("{}\n".format(RULE))
    out.write(" UI        http://127.0.0.1:{}/ui\n".format(bound_port))
    out.write(" MCP       POST http://127.0.0.1:{}/mcp    (JSON-RPC 2.0)\n".format(bound_port))
    out.write(" SSE       GET  http://127.0.0.1:{}/sse\n".format(bound_port))
    out.write(" CHAT      POST http://127.0.0.1:{}/chat   {{\"prompt\": \"scan my directories\"}}\n".format(bound_port))
    out.write(" HEALTH    GET  http://127.0.0.1:{}/health\n".format(bound_port))
    settings = http_settings()
    out.write(" AUTH      {}\n".format(
        "bearer token required on /mcp /chat /messages /sse"
        if settings["token"] else "none (loopback bind only)"))
    out.write(" CORS      {}\n".format(", ".join(settings["cors_origins"]) or "no cross-origin access"))
    if host in ("0.0.0.0", "::", ""):
        for ip in lan_addresses():
            out.write(" LAN       http://{}:{}/ui\n".format(ip, bound_port))
    out.write(" PORT      bound {} (requested {}){}\n".format(
        bound_port, requested_port,
        "  <-- FAILOVER from {}".format(failover_from) if failover_from else ""))
    out.write(" VAULT     {}  (journal_mode={}, timeout=10.0s)\n".format(
        vault["path"], vault["journal_mode"]))
    out.write(" CELLS     {} registered / {} in canon\n".format(
        app.cells.count(), CELL_COUNT))
    out.write(" STDIO     {}\n".format(
        "serving on stdin/stdout" if stdio_active else
        "not active (stdin is a tty; pass --stdio to force)"))
    out.write(" RUNTIME   python {}  ·  stdlib only  ·  pid {}\n".format(
        sys.version.split()[0], os.getpid()))
    out.write(" ENV FILE  {}\n".format(describe_env(getattr(app, "env_report", None))))
    out.write(" dRPC      statistics {} · keys {} · nodecore {} · owner {}\n".format(
        "set" if present["statistics"] else "missing",
        "set" if present["keys"] else "missing",
        "set" if present["nodecore"] else "missing",
        "set" if present["owner_id"] else "missing"))
    out.write(" SIGIL     {}  ·  prompt {}\n".format(AGENT_SIGIL, PROMPT_USER_HOST))
    out.write("{}\n".format(RULE))
    out.write(" Ctrl+C to stop.  Unattended: systemd/honeycomb.service (install.sh)\n\n")
    out.flush()


def serve_stdio(app: HoneycombApp) -> int:
    """JSON-RPC over stdin/stdout. Logs never touch stdout (they go to stderr)."""
    stdin, stdout = sys.stdin, sys.stdout
    handled = 0
    for line in stdin:
        stripped = line.strip()
        if not stripped:
            continue
        try:
            response = app.mcp.handle_line(stripped)
        except Exception as exc:  # a bad line must not kill the transport
            response = json.dumps({
                "jsonrpc": "2.0", "id": None,
                "error": {"code": -32603,
                          "message": "transport error: {}: {}".format(
                              type(exc).__name__, exc)},
            })
        if response is None:
            continue
        stdout.write(response + "\n")
        stdout.flush()
        handled += 1
    app.log("stdio transport closed after {} responses (EOF on stdin)".format(handled))
    return 0


def build_parser() -> argparse.ArgumentParser:
    """The command-line parser for honeycomb_mcp_server.py."""
    parser = argparse.ArgumentParser(
        prog="honeycomb_mcp_server.py",
        description="Honeycomb Cloud MCP Cluster Server v{} — {}".format(VERSION, ARCHITECT),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Examples:\n"
               "  python3 honeycomb_mcp_server.py --hybrid 8080\n"
               "  python3 honeycomb_mcp_server.py --stdio\n"
               "  python3 honeycomb_mcp_server.py --manifest\n"
               "  python3 honeycomb_mcp_server.py --write-env-file ~/.config/honeycomb/honeycomb.env\n"
               "  python3 honeycomb_mcp_server.py --check-env\n",
    )
    parser.add_argument("--hybrid", nargs="?", const=DEFAULT_PORT, type=int,
                        default=None, metavar="PORT",
                        help="serve stdio + HTTP/SSE + /ui on PORT (default 8080)")
    parser.add_argument("--stdio", action="store_true",
                        help="serve MCP on stdin/stdout (combine with --hybrid for both)")
    parser.add_argument("--host", default=None,
                        help="bind address (default $HONEYCOMB_HOST, else 127.0.0.1). A bind "
                             "beyond loopback (e.g. 0.0.0.0 for a phone on the LAN) also needs "
                             "HONEYCOMB_HTTP_TOKEN; clients then send Authorization: Bearer <token>")
    parser.add_argument("--port", type=int, default=None,
                        help="alias for the --hybrid port")
    parser.add_argument("--vault", default=None,
                        help="SQLite vault path (default <repo>/vault_store.db)")
    parser.add_argument("--env-file", default=None, metavar="PATH",
                        help="env file to read at startup (default: $HONEYCOMB_ENV_FILE, "
                             "then <repo>/.env, then ~/.config/honeycomb/honeycomb.env)")
    parser.add_argument("--write-env-file", default=None, metavar="PATH",
                        help="create an env file template (0600) if it is missing, then exit")
    parser.add_argument("--check-env", action="store_true",
                        help="print the env-file report and dRPC credential presence, then exit")
    parser.add_argument("--rate-limit", type=int,
                        default=int(os.environ.get("HONEYCOMB_RATE_LIMIT", "120")),
                        help="requests per window per client (default 120)")
    parser.add_argument("--rate-window", type=float,
                        default=float(os.environ.get("HONEYCOMB_RATE_WINDOW", "60")),
                        help="sliding window in seconds (default 60)")
    parser.add_argument("--manifest", action="store_true",
                        help="print the 37-server MCP config manifest and exit")
    parser.add_argument("--version", action="store_true", help="print version and exit")
    return parser


def resolve_host(args: argparse.Namespace) -> str:
    """The bind address: --host, else $HONEYCOMB_HOST (env file included), else 127.0.0.1."""
    return (args.host or os.environ.get("HONEYCOMB_HOST", "").strip()
            or DEFAULT_HTTP_HOST)


def main(argv=None) -> int:
    """Run the server: stdio, HTTP or both. Returns 2 when the bind is refused or fails."""
    harden_streams()
    args = build_parser().parse_args(argv)

    if args.version:
        print("{} v{}".format(SERVER_NAME, VERSION))
        print("runbook {}".format(RUNBOOK_VERSION))
        print(ARCHITECT)
        return 0

    if args.write_env_file:
        try:
            result = ensure_env_file(args.write_env_file)
        except Exception as exc:
            sys.stderr.write("cannot write env file: {}\n".format(exc))
            return 1
        print(json.dumps(result, indent=2))
        return 0

    # Env file first: honeycomb.drpc reads its tokens from os.environ at call
    # time, and the vault path below honours HONEYCOMB_VAULT. Only names are
    # reported, never a value.
    env_report = load_env_file(path=args.env_file, root=ROOT)
    for warning in env_report["warnings"]:
        sys.stderr.write("env file warning: {}\n".format(warning))
    for error in env_report["errors"]:
        sys.stderr.write("env file: {}\n".format(error))

    if args.check_env:
        present = drpc_presence()
        print(json.dumps({
            "env_file": env_report,
            "present": present,
            "drpc": drpc_configuration(),
            "env_file_var": ENV_FILE_VAR,
            "complete": all(present.values()),
            "note": "names and booleans only; no token value is printed",
        }, indent=2))
        return 0 if all(present.values()) else 1

    args.host = resolve_host(args)

    app = HoneycombApp(
        root=ROOT,
        vault_path=args.vault,
        host=args.host,
        port=args.port or args.hybrid or DEFAULT_PORT,
        rate_limit=args.rate_limit,
        rate_window=args.rate_window,
    )
    app.env_report = env_report

    if args.manifest:
        manifest = app.load_manifest()
        app.close()
        if not manifest:
            sys.stderr.write("manifest not found at {}\n".format(app.manifest_path))
            return 1
        print(json.dumps(manifest, indent=2))
        return 0

    requested_port = args.hybrid if args.hybrid is not None else args.port
    stdio_only = args.stdio and requested_port is None
    if requested_port is None:
        requested_port = DEFAULT_PORT

    if stdio_only:
        app.log("{} v{} starting in stdio mode (pid {})".format(
            SERVER_NAME, VERSION, os.getpid()))
        startup_heartbeat(mode="stdio", log=app.log)
        try:
            return serve_stdio(app)
        finally:
            app.close()

    try:
        server, bound_port, failover_from = bind_http_server(
            app, host=args.host, port=requested_port, log=app.log)
    except InsecureBindError as exc:
        sys.stderr.write("FATAL: {}\n".format(exc))
        app.close()
        return 2
    except OSError as exc:
        sys.stderr.write("FATAL: cannot bind {}:{} — {}\n".format(
            args.host, requested_port, exc))
        app.close()
        return 2

    app.port = bound_port
    app.host = args.host
    startup_heartbeat(mode="http", log=app.log)
    stdio_active = bool(args.stdio) or not sys.stdin.isatty()

    print_banner(app, bound_port, requested_port, failover_from, stdio_active, args.host)

    if stdio_active:
        threading.Thread(target=serve_stdio, args=(app,), daemon=True,
                         name="honeycomb-stdio").start()

    def _stop(signum, _frame):
        app.log("signal {} received, shutting down".format(signum))
        server.stop_event.set()
        for channel in list(server.sse_sessions.values()):
            try:
                channel.put(None)
            except Exception:
                pass  # a closed SSE channel needs no stop signal
        threading.Thread(target=server.shutdown, daemon=True).start()

    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(sig, _stop)
        except (ValueError, OSError):
            pass  # not the main thread or no such signal here: Ctrl-C still stops it

    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        app.log("keyboard interrupt, shutting down")
    finally:
        server.stop_event.set()
        try:
            server.server_close()
        except Exception:
            pass  # the socket is already closed; shutdown continues
        app.close()
        sys.stderr.write("honeycomb stopped cleanly\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
