#!/usr/bin/env python3
# PURPOSE: Operator script that runs sqlite lock storm for honeycomb-mcp-server.
"""CHAOS: sqlite lock storm.

Hammers the WAL vault from N concurrent connections and reports how many
transactions failed with a real lock error. Runbook §3 says WAL + timeout=10.0
resolves the "SQLite WAL lock error"; this script measures whether that holds.

    python3 scripts/chaos/sqlite_lock_storm.py --threads 8 --writes 75
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys
import tempfile
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from honeycomb.vault import Vault  # noqa: E402


def worker(path: str, index: int, writes: int, errors: list, done: list) -> None:
    conn = sqlite3.connect(path, timeout=10.0, check_same_thread=False)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=10000")
        for i in range(writes):
            try:
                conn.execute(
                    "INSERT INTO memory (key, value, updated_at) VALUES (?,?,?)"
                    " ON CONFLICT(key) DO UPDATE SET value=excluded.value,"
                    " updated_at=excluded.updated_at",
                    ("chaos:{}:{}".format(index, i % 10), str(i), time.time()),
                )
                conn.commit()
                done.append(1)
            except sqlite3.OperationalError as exc:
                errors.append("{}: {}".format(type(exc).__name__, exc))
    finally:
        conn.close()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="WAL concurrency storm")
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--writes", type=int, default=75, help="writes per thread")
    parser.add_argument("--vault", default=None)
    args = parser.parse_args(argv)

    path = args.vault or os.path.join(tempfile.mkdtemp(), "storm.db")
    vault = Vault(path)
    errors: list = []
    done: list = []
    started = time.perf_counter()
    threads = [
        threading.Thread(target=worker, args=(path, i, args.writes, errors, done))
        for i in range(args.threads)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    elapsed = time.perf_counter() - started

    integrity = vault.integrity_check()
    mode = vault.journal_mode()
    stats = vault.stats()
    vault.close()

    total = args.threads * args.writes
    print("chaos: sqlite_lock_storm")
    print("  vault              {}".format(path))
    print("  journal_mode       {}".format(mode))
    print("  threads            {}".format(args.threads))
    print("  writes attempted   {}".format(total))
    print("  writes committed   {}".format(len(done)))
    print("  lock errors        {}".format(len(errors)))
    print("  integrity_check    {}".format(integrity))
    print("  memory rows        {}".format(stats["memory_keys"]))
    print("  elapsed            {:.3f} s".format(elapsed))
    if errors:
        print("  first error        {}".format(errors[0]))
        print("RESULT: FAIL — WAL did not absorb the storm")
        return 1
    if integrity != "ok":
        print("RESULT: FAIL — integrity check returned {!r}".format(integrity))
        return 1
    print("RESULT: PASS — {} concurrent writes, zero lock errors, integrity ok".format(len(done)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
