#!/usr/bin/env python3
# PURPOSE: Operator script that runs rate limit flood for honeycomb-mcp-server.
"""CHAOS: rate-limit flood.

Starts the real server with a tiny limit and proves the sliding window returns
429 with a Retry-After header (runbook §3).

    python3 scripts/chaos/rate_limit_flood.py --limit 3 --requests 8
"""

from __future__ import annotations

import argparse
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from _harness import Server, free_port, post_json  # noqa: E402


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Rate limiter proof")
    parser.add_argument("--limit", type=int, default=3)
    parser.add_argument("--requests", type=int, default=8)
    parser.add_argument("--window", type=float, default=30.0)
    args = parser.parse_args(argv)

    port = free_port()
    server = Server(port, extra_args=[
        "--rate-limit", str(args.limit),
        "--rate-window", str(args.window),
    ])
    try:
        if not server.wait_ready(port=port):
            print("server did not start; log:")
            print(server.log_text()[-2000:])
            return 2
        statuses = []
        retry_after = None
        for _ in range(args.requests):
            status, headers, payload = post_json(
                "http://127.0.0.1:{}/chat".format(port), {"prompt": "status"})
            statuses.append(status)
            if status == 429 and retry_after is None:
                retry_after = headers.get("Retry-After")
        ok = statuses.count(200) == args.limit and 429 in statuses
        print("chaos: rate_limit_flood")
        print("  limit / window     {} / {}s".format(args.limit, args.window))
        print("  requests sent      {}".format(args.requests))
        print("  statuses           {}".format(statuses))
        print("  allowed            {}".format(statuses.count(200)))
        print("  limited            {}".format(statuses.count(429)))
        print("  retry-after        {}".format(retry_after))
        if ok and retry_after and int(retry_after) >= 1:
            print("RESULT: PASS — {} allowed, {} rejected with Retry-After: {}".format(
                statuses.count(200), statuses.count(429), retry_after))
            return 0
        print("RESULT: FAIL — limiter did not behave as specified")
        return 1
    finally:
        server.stop()


if __name__ == "__main__":
    sys.exit(main())
