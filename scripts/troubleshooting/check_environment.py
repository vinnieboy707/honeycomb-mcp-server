#!/usr/bin/env python3
# PURPOSE: Operator script that runs check environment for honeycomb-mcp-server.
"""TROUBLESHOOTING: environment check for the runbook's pre-resolved errors.

Covers: python3 present and new enough, sqlite WAL support, utf-8 stdout (the
cp1252 UnicodeEncodeError), writable repo/data dirs, port availability, git,
systemd --user and lingering.

    python3 scripts/troubleshooting/check_environment.py
"""

from __future__ import annotations

import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PASS, FAIL, WARN = "PASS", "FAIL", "WARN"
results = []


def record(name: str, status: str, detail: str) -> None:
    results.append((name, status, detail))
    print("  [{}] {:<26} {}".format(status, name, detail))


def check_python() -> None:
    ok = sys.version_info >= (3, 8)
    record("python3 >= 3.8", PASS if ok else FAIL,
           sys.version.split()[0] + " at " + sys.executable)


def check_sqlite_wal() -> None:
    try:
        path = os.path.join(tempfile.mkdtemp(), "wal_check.db")
        conn = sqlite3.connect(path, timeout=10.0)
        mode = conn.execute("PRAGMA journal_mode=WAL").fetchone()[0]
        conn.close()
        record("sqlite WAL", PASS if str(mode).lower() == "wal" else FAIL,
               "sqlite {} journal_mode={}".format(sqlite3.sqlite_version, mode))
    except sqlite3.Error as exc:
        record("sqlite WAL", FAIL, str(exc))


def check_encoding() -> None:
    problem = None
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
            stream.write("utf-8 probe: ▓▒░ ✓\n")
            stream.flush()
        except (AttributeError, ValueError, OSError) as exc:
            problem = str(exc)
    record("utf-8 stdout", PASS if problem is None else FAIL,
           problem or "reconfigured (PYTHONIOENCODING={})".format(
               os.environ.get("PYTHONIOENCODING", "unset")))


def check_writable() -> None:
    for label, path in (("repo writable", ROOT),
                        ("vault dir writable", os.path.dirname(
                            os.environ.get("HONEYCOMB_VAULT",
                                           os.path.join(ROOT, "vault_store.db"))))):
        try:
            probe = os.path.join(path, ".honeycomb-write-probe")
            with open(probe, "w") as fh:
                fh.write("ok")
            os.unlink(probe)
            record(label, PASS, path)
        except OSError as exc:
            record(label, FAIL, "{}: {}".format(path, exc))


def check_ports() -> None:
    for port in (8080, 8081):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("0.0.0.0", port))
            record("port {}".format(port), PASS, "free")
        except OSError:
            record("port {}".format(port), WARN,
                   "in use — the server will fail over to the next port")
        finally:
            sock.close()


def check_git() -> None:
    git = shutil.which("git")
    if not git:
        record("git", WARN, "not installed — `update` will refuse (correctly)")
        return
    proc = subprocess.run([git, "--version"], capture_output=True, text=True)
    inside = os.path.isdir(os.path.join(ROOT, ".git"))
    record("git", PASS, "{} · checkout={}".format(proc.stdout.strip(), inside))


def check_systemd() -> None:
    if not shutil.which("systemctl"):
        record("systemd --user", WARN, "systemctl not present on this host")
        return
    env = subprocess.run(["systemctl", "--user", "show-environment"],
                         capture_output=True, text=True)
    record("systemd --user", PASS if env.returncode == 0 else WARN,
           "reachable" if env.returncode == 0 else (env.stderr.strip()[:120] or "unreachable"))
    if shutil.which("loginctl"):
        user = os.environ.get("USER") or os.environ.get("LOGNAME") or "jeffrey"
        linger = subprocess.run(["loginctl", "show-user", user, "-p", "Linger"],
                                capture_output=True, text=True)
        state = linger.stdout.strip() or linger.stderr.strip()[:120]
        record("lingering", PASS if "Linger=yes" in linger.stdout else WARN,
               state or "unknown (needs lingering for boot-without-login)")


def main() -> int:
    print("check_environment: {}".format(ROOT))
    check_python()
    check_sqlite_wal()
    check_encoding()
    check_writable()
    check_ports()
    check_git()
    check_systemd()
    failures = sum(1 for _, status, _ in results if status == FAIL)
    warnings = sum(1 for _, status, _ in results if status == WARN)
    print("\n{} checks · {} failed · {} warnings".format(len(results), failures, warnings))
    if failures:
        print("RESULT: FAIL")
        return 1
    print("RESULT: OK{}".format(" (warnings are non-blocking)" if warnings else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
