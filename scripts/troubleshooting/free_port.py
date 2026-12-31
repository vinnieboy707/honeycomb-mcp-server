#!/usr/bin/env python3
# PURPOSE: Operator script that runs free port for honeycomb-mcp-server.
"""TROUBLESHOOTING: free a TCP port (report first, kill only with --kill).

    python3 scripts/troubleshooting/free_port.py 8080
    python3 scripts/troubleshooting/free_port.py 8080 --kill

Finding logic: `ss -ltnp` when available, else a /proc net+fd scan. It refuses to
signal PID 1 or itself.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import signal
import socket
import subprocess
import sys


def port_in_use(port: int, host: str = "0.0.0.0") -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind((host, port))
        return False
    except OSError:
        return True
    finally:
        sock.close()


def listeners_via_ss(port: int):
    if not shutil.which("ss"):
        return []
    proc = subprocess.run(["ss", "-ltnpH"], capture_output=True, text=True)
    found = []
    for line in proc.stdout.splitlines():
        if ":{} ".format(port) in line or line.rstrip().endswith(":{}".format(port)):
            for pid, name in re.findall(r'pid=(\d+),fd=\d+\)\s+"?([^"/]*)', line):
                found.append((int(pid), name.strip('"')))
    return found


def listeners_via_proc(port: int):
    inodes = set()
    for table in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            with open(table, "r", encoding="utf-8") as fh:
                next(fh, None)
                for line in fh:
                    fields = line.split()
                    if len(fields) < 10:
                        continue
                    local, state, inode = fields[1], fields[3], fields[9]
                    if state != "0A":  # LISTEN
                        continue
                    if int(local.split(":")[1], 16) == port:
                        inodes.add(inode)
        except OSError:
            continue
    found = []
    if not inodes:
        return found
    for pid_dir in os.listdir("/proc"):
        if not pid_dir.isdigit():
            continue
        fd_dir = os.path.join("/proc", pid_dir, "fd")
        try:
            for fd in os.listdir(fd_dir):
                try:
                    target = os.readlink(os.path.join(fd_dir, fd))
                except OSError:
                    continue
                match = re.match(r"socket:\[(\d+)\]", target)
                if match and match.group(1) in inodes:
                    try:
                        with open(os.path.join("/proc", pid_dir, "comm")) as comm:
                            found.append((int(pid_dir), comm.read().strip()))
                    except OSError:
                        found.append((int(pid_dir), "?"))
                    break
        except (OSError, PermissionError):
            continue
    return found


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Free a TCP port")
    parser.add_argument("port", nargs="?", type=int, default=8080)
    parser.add_argument("--kill", action="store_true", help="send SIGTERM to the listeners")
    args = parser.parse_args(argv)

    print("free_port: {}".format(args.port))
    if not port_in_use(args.port):
        print("  port is free — nothing to do")
        return 0

    found = listeners_via_ss(args.port) or listeners_via_proc(args.port)
    if not found:
        print("  port is in use but no owning process was visible (need root for another user's socket)")
        print("  re-run with sudo for the full picture")
        return 1
    for pid, name in found:
        print("  held by pid {} ({})".format(pid, name))

    if not args.kill:
        print("  reporting only. re-run with --kill to send SIGTERM")
        print("  the Honeycomb server also fails over automatically: 8080 -> 8081")
        return 0

    errors = 0
    for pid, name in found:
        if pid in (1, os.getpid()):
            print("  refusing to signal pid {}".format(pid))
            errors += 1
            continue
        try:
            os.kill(pid, signal.SIGTERM)
            print("  SIGTERM -> {}".format(pid))
        except OSError as exc:
            print("  cannot signal {}: {}".format(pid, exc))
            errors += 1
    for _ in range(20):
        if not port_in_use(args.port):
            print("RESULT: port {} is free".format(args.port))
            return 0
        import time
        time.sleep(0.1)
    print("RESULT: port still in use ({} signal error(s))".format(errors))
    return 1


if __name__ == "__main__":
    sys.exit(main())
