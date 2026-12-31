#!/usr/bin/env python3
# PURPOSE: Operator script that runs verify manifest packages for honeycomb-mcp-server.
"""TROUBLESHOOTING: verify the 37-server manifest's npm packages resolve.

The manifest is a wiring list, not code — so check it instead of trusting it.
Runs `npm view <package> version` for every npx row and reports OK / NOT FOUND /
SKIPPED (no npm, or a non-npx transport).

    python3 scripts/troubleshooting/verify_manifest_packages.py
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST = os.path.join(ROOT, "config", "honeycomb_mcp_manifest.json")


def package_name(entry: dict):
    if entry.get("command") != "npx":
        return None, None
    args = entry.get("args") or []
    for arg in args:
        if arg in ("-y", "--yes") or arg.startswith("-"):
            continue
        token = arg.split("@")[0] if arg.startswith("@") else arg.split("@")[0]
        # keep scoped names intact: @scope/name@version -> @scope/name
        if arg.startswith("@"):
            parts = arg.split("/")
            if len(parts) >= 2:
                token = parts[0] + "/" + parts[1].split("@")[0]
            else:
                token = arg
        else:
            token = arg.split("@")[0]
        if token.startswith("http"):
            return None, None
        return token, arg
    return None, None


def main() -> int:
    if not shutil.which("npm"):
        print("verify_manifest: npm not installed — cannot check npm packages")
        print("RESULT: SKIPPED (install Node.js to verify)")
        return 2
    with open(MANIFEST, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    servers = manifest.get("mcpServers", {})
    print("verify_manifest: {} rows in {}".format(len(servers), MANIFEST))

    ok = missing = skipped = 0
    for name, entry in servers.items():
        package, spec = package_name(entry)
        if not package:
            skipped += 1
            print("  [SKIP] {:<20} {} transport".format(
                name, entry.get("url") or entry.get("command")))
            continue
        proc = subprocess.run(["npm", "view", package, "version"],
                              capture_output=True, text=True, timeout=90)
        if proc.returncode == 0 and proc.stdout.strip():
            ok += 1
            print("  [ OK ] {:<20} {} -> {}".format(name, package, proc.stdout.strip()))
        else:
            missing += 1
            print("  [MISS] {:<20} {} ({})".format(
                name, package, (proc.stderr or "").strip().splitlines()[-1:] or "not found"))

    print("\n{} resolved · {} unresolved · {} skipped".format(ok, missing, skipped))
    if missing:
        print("RESULT: PARTIAL — fix or drop the unresolved rows in config/honeycomb_mcp_manifest.json")
        return 1
    print("RESULT: OK — every npx package in the manifest resolved")
    return 0


if __name__ == "__main__":
    sys.exit(main())
