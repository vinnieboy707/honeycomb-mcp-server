#!/usr/bin/env python3
# PURPOSE: Operator script that runs repair vault for honeycomb-mcp-server.
"""TROUBLESHOOTING: repair the SQLite vault.

Runbook §3: "SQLite WAL lock error -> PRAGMA journal_mode=WAL, timeout=10.0".
This script reports real integrity/WAL state, forces a WAL checkpoint and
VACUUMs the file. It never deletes rows.

    python3 scripts/troubleshooting/repair_vault.py [--vault PATH] [--dry-run]
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from honeycomb.vault import Vault  # noqa: E402


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Repair the Honeycomb vault")
    parser.add_argument("--vault", default=os.environ.get(
        "HONEYCOMB_VAULT", os.path.join(ROOT, "vault_store.db")))
    parser.add_argument("--dry-run", action="store_true",
                        help="report only, change nothing")
    args = parser.parse_args(argv)

    path = os.path.abspath(os.path.expanduser(args.vault))
    print("repair_vault: {}".format(path))
    if not os.path.exists(path):
        print("  MISSING — no vault at that path.")
        print("  The server creates it on first start: python3 honeycomb_mcp_server.py --hybrid 8080")
        return 1

    before = os.path.getsize(path)
    vault = Vault(path)
    try:
        mode = vault.journal_mode()
        integrity = vault.integrity_check()
        stats = vault.stats()
        print("  journal_mode       {}".format(mode))
        print("  integrity_check    {}".format(integrity))
        print("  size_before        {} bytes".format(before))
        print("  chat rows          {}".format(stats["chat_rows"]))
        print("  memory keys        {}".format(stats["memory_keys"]))
        print("  cells              {}".format(stats["cells"]))
        if integrity != "ok":
            print("RESULT: FAIL — integrity_check returned {!r}; back up the file before "
                  "touching it again".format(integrity))
            return 1
        if args.dry_run:
            print("RESULT: OK (dry run — nothing changed)")
            return 0
        with vault._lock:  # same connection, explicit maintenance
            wal = vault._conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
            print("  wal_checkpoint     {}".format(tuple(wal) if wal else "n/a"))
            vault._conn.execute("VACUUM")
            vault._conn.commit()
        after = os.path.getsize(path)
        print("  size_after         {} bytes".format(after))
        print("  reclaimed          {} bytes".format(max(0, before - after)))
        print("RESULT: OK — vault checkpointed and vacuumed, journal_mode={}".format(
            vault.journal_mode()))
        return 0
    except sqlite3.Error as exc:
        print("RESULT: FAIL — sqlite error: {}: {}".format(type(exc).__name__, exc))
        return 1
    finally:
        vault.close()


if __name__ == "__main__":
    sys.exit(main())
