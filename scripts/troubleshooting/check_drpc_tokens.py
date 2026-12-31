#!/usr/bin/env python3
# PURPOSE: Operator script that runs check drpc tokens for honeycomb-mcp-server.
"""Which of the four dRPC credentials are set. Names only — never a value.

    python3 scripts/troubleshooting/check_drpc_tokens.py
    python3 scripts/troubleshooting/check_drpc_tokens.py --line    # ok|... / missing|...

Read-only: it loads the env file and looks at the environment. No request is
made. Exit code is 0 only when all four are set, so a shell can branch on it.

install.sh runs this at the end and prints the result in its summary, so the
summary says whether dRPC will work yet.
"""

from __future__ import annotations

import argparse
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from honeycomb.drpc import (  # noqa: E402
    ENV_KEYS,
    ENV_NODECORE,
    ENV_OWNER,
    ENV_STATISTICS,
    presence,
)
from honeycomb.envfile import ENV_FILE_VAR, load_env_file  # noqa: E402

CREDENTIALS = (
    ("statistics", ENV_STATISTICS),
    ("keys", ENV_KEYS),
    ("nodecore", ENV_NODECORE),
    ("owner_id", ENV_OWNER),
)


def split(present: dict) -> tuple:
    """(set names, missing names) in a stable order."""
    have = [name for key, name in CREDENTIALS if present.get(key)]
    missing = [name for key, name in CREDENTIALS if not present.get(key)]
    return have, missing


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="check_drpc_tokens.py",
        description="Report which dRPC credentials are set. Never prints a value.")
    parser.add_argument("--env-file", default=None,
                        help="env file to read (default: the server's search order)")
    parser.add_argument("--line", action="store_true",
                        help="one line for a script: 'ok|NAMES' or 'missing|NAMES'")
    args = parser.parse_args(argv)

    report = load_env_file(
        path=args.env_file or (os.environ.get(ENV_FILE_VAR) or "").strip() or None,
        root=ROOT,
    )
    have, missing = split(presence())

    if args.line:
        if missing:
            print("missing|" + " ".join(missing))
        else:
            print("ok|" + " ".join(have))
        return 0 if not missing else 1

    path = report.get("path")
    print("env file: {}".format(
        "{} (mode {})".format(path, report.get("mode")) if path else "not found"))
    print("dRPC: {} of {} credentials set".format(len(have), len(CREDENTIALS)))
    if have:
        print("set: {}".format(" ".join(have)))
    if missing:
        print("missing: {}".format(" ".join(missing)))
        print("dRPC calls will NOT work yet — paste the missing values into")
        print("  {}".format(path or os.path.join(ROOT, ".env")))
        print("then restart the server.")
    else:
        print("dRPC calls will work.")

    for warning in report.get("warnings") or []:
        sys.stderr.write("warning: {}\n".format(warning))
    for error in report.get("errors") or []:
        sys.stderr.write("env file: {}\n".format(error))
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
