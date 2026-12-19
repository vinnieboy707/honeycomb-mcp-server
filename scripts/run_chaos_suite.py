#!/usr/bin/env python3
"""Run the whole chaos suite for real and print one summary table.

    python3 scripts/run_chaos_suite.py

Each script starts its own server on a free port, measures something, and exits
0 only when the measured behaviour matches the runbook. Safe to re-run.

A scenario is PASS on exit 0. It is SKIP only when it exits 2 AND prints the
line "RESULT: SKIP" itself. Anything else is FAIL: a missing script (python
also exits 2 for "can't open file"), a crash, or a bare exit 2.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SUITE = [
    ("sqlite lock storm", ["scripts/chaos/sqlite_lock_storm.py",
                           "--threads", "8", "--writes", "50"]),
    ("port collision failover", ["scripts/chaos/port_collision.py"]),
    ("rate limit flood", ["scripts/chaos/rate_limit_flood.py"]),
]


SKIP_MARKER = "RESULT: SKIP"


def verdict_for(code: int, output: str, script_present: bool) -> str:
    """PASS on exit 0; SKIP only on exit 2 with the scenario's own SKIP line; else FAIL."""
    if not script_present:
        return "FAIL"
    if code == 0:
        return "PASS"
    if code == 2 and SKIP_MARKER in output:
        return "SKIP"
    return "FAIL"


def main(suite=None) -> int:
    """Run every scenario (SUITE, or `suite` for tests); return 1 if any FAILs."""
    print("honeycomb chaos suite — {}".format(ROOT))
    print("=" * 68)
    results = []
    started_all = time.perf_counter()
    for name, script in (SUITE if suite is None else suite):
        print("\n>>> {}  ({})".format(name, " ".join(script)))
        started = time.perf_counter()
        script_path = os.path.join(ROOT, script[0])
        if not os.path.isfile(script_path):
            print("scenario script missing: {}".format(script_path))
            results.append((name, verdict_for(2, "", False), 0.0))
            continue
        proc = subprocess.run([sys.executable] + script, cwd=ROOT,
                              capture_output=True, text=True)
        elapsed = time.perf_counter() - started
        output = (proc.stdout or "") + (proc.stderr or "")
        print(output.rstrip())
        results.append((name, verdict_for(proc.returncode, output, True), elapsed))

    print("\n" + "=" * 68)
    print("{:<28} {:>8} {:>10}".format("scenario", "result", "seconds"))
    print("-" * 68)
    failures = 0
    for name, verdict, elapsed in results:
        if verdict == "FAIL":
            failures += 1
        print("{:<28} {:>8} {:>10.2f}".format(name, verdict, elapsed))
    print("-" * 68)
    print("{:.2f}s total · {} scenario(s) failed".format(
        time.perf_counter() - started_all, failures))
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
