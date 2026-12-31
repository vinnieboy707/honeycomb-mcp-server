# PURPOSE: Test file that checks test conformance for honeycomb-mcp-server.
"""Conformance check passes on this tree and fails on a broken AGENTS.md rule."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "scripts", "conformance_check.py")


class TestConformanceCheck(unittest.TestCase):
    def test_conformance_passes_on_this_tree(self):
        proc = subprocess.run([sys.executable, SCRIPT], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("0 broken", proc.stdout)

    def test_conformance_fails_and_names_rule_when_agents_md_loses_a_fact(self):
        broken_root = tempfile.mkdtemp(prefix="conf-broken-")
        try:
            target = os.path.join(broken_root, "repo")
            shutil.copytree(ROOT, target, ignore=shutil.ignore_patterns(".git", "__pycache__", "*.db", "node_modules"))
            agents = os.path.join(target, "AGENTS.md")
            with open(agents, encoding="utf-8") as handle:
                text = handle.read()
            text = text.replace("Base, chain id 8453", "Base, chain id 1")
            with open(agents, "w", encoding="utf-8") as handle:
                handle.write(text)
            proc = subprocess.run([sys.executable, os.path.join(target, "scripts", "conformance_check.py")],
                                  cwd=target, capture_output=True, text=True)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("BROKEN", proc.stdout)
            self.assertIn("R01", proc.stdout)
        finally:
            shutil.rmtree(broken_root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
