#!/usr/bin/env python3
# PURPOSE: Operator script that runs port collision for honeycomb-mcp-server.
"""CHAOS: port collision -> automatic failover.

Occupies a port for real, starts the real server on it, and proves the runbook
behaviour: "Port 8080 in use -> fail over to 8081 automatically, log the switch".

    python3 scripts/chaos/port_collision.py            # dynamic port pair
    python3 scripts/chaos/port_collision.py --port 8080  # force 8080 -> 8081
"""

from __future__ import annotations

import argparse
import os
import socket
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from _harness import Server, free_port_pair  # noqa: E402


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Port collision failover proof")
    parser.add_argument("--port", type=int, default=None,
                        help="port to occupy (default: a fresh pair)")
    args = parser.parse_args(argv)

    base = args.port or free_port_pair()
    blocker = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    blocker.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        blocker.bind(("127.0.0.1", base))
    except OSError as exc:
        print("cannot occupy port {}: {}".format(base, exc))
        print("RESULT: SKIP — that port is already held by something else")
        return 2
    blocker.listen(1)

    server = Server(base, host="127.0.0.1")
    try:
        ready = server.wait_ready(port=base + 1)
        log = server.log_text()
        failover_line = next(
            (line.strip() for line in log.splitlines() if "PORT FAILOVER" in line), "")
        bound_ok = "bound {}".format(base + 1) in log
        print("chaos: port_collision")
        print("  occupied port      {}".format(base))
        print("  requested port     {}".format(base))
        print("  server ready on    {}".format(base + 1 if ready else "nothing"))
        print("  failover log line  {}".format(failover_line or "(none)"))
        print("  service url        http://127.0.0.1:{}/ui".format(base + 1))
        if ready and bound_ok and failover_line:
            print("RESULT: PASS — server failed over {} -> {} and logged the switch".format(
                base, base + 1))
            return 0
        print("RESULT: FAIL — no verified failover")
        print(log[-2000:])
        return 1
    finally:
        server.stop()
        blocker.close()


if __name__ == "__main__":
    sys.exit(main())
