"""Relay gate step 1 must catch a syntax error in the relay's ES-module .js files.

Readiness R-MAIN-1 (ledger ready-relay-gate-syntax-pass-must-catch-esm-erro):
`node --check file.js` exits 0 on a broken ES module under Node 22's module
detection, so step 1 of relay-worker/scripts/gate.sh printed `ok` and the break
was only caught at step 13. These tests run the real gate.sh on a scratch copy
of relay-worker with a planted error, so nothing in the repo is touched.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELAY = os.path.join(ROOT, "relay-worker")


def scratch_copy(folder: str) -> str:
    """Copy relay-worker and the repo scripts it names (../scripts) into folder."""
    shutil.copytree(RELAY, os.path.join(folder, "relay-worker"),
                    ignore=shutil.ignore_patterns("node_modules", ".wrangler"))
    shutil.copytree(os.path.join(ROOT, "scripts"), os.path.join(folder, "scripts"),
                    ignore=shutil.ignore_patterns("__pycache__"))
    return os.path.join(folder, "relay-worker")


class RelayGateSyntaxStep(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.relay = scratch_copy(self.tmp.name)

    def run_gate(self) -> subprocess.CompletedProcess:
        return subprocess.run(["sh", "scripts/gate.sh"], cwd=self.relay,
                              capture_output=True, text=True, timeout=600, check=False)

    def plant(self, rel: str, text: str) -> None:
        with open(os.path.join(self.relay, rel), "a", encoding="utf-8") as handle:
            handle.write(text)

    def test_esm_syntax_error_in_src_fails_step_1(self) -> None:
        self.plant("src/intent-gate.js", "\nexport function evaluateIntent( {\n")
        proc = self.run_gate()
        out = proc.stdout + proc.stderr
        self.assertEqual(proc.returncode, 1, out[-3000:])
        self.assertNotIn("gate 2:", out)
        self.assertNotIn("ok src/intent-gate.js", out)

    def test_esm_syntax_error_in_core_base_fails_step_1(self) -> None:
        self.plant("src/core-base.js", "\nexport const = ;\n")
        proc = self.run_gate()
        out = proc.stdout + proc.stderr
        self.assertEqual(proc.returncode, 1, out[-3000:])
        self.assertNotIn("gate 2:", out)

    def test_every_real_src_file_parses_as_a_module(self) -> None:
        src = os.path.join(RELAY, "src")
        names = sorted(n for n in os.listdir(src) if n.endswith(".js"))
        self.assertTrue(names)
        for name in names:
            with open(os.path.join(src, name), "rb") as handle:
                proc = subprocess.run(["node", "--input-type=module", "--check"],
                                      stdin=handle, capture_output=True, text=True, check=False)
            self.assertEqual(proc.returncode, 0, name + ": " + proc.stderr)


if __name__ == "__main__":
    unittest.main()
