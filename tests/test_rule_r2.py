# PURPOSE: Test file that checks test rule r2 for honeycomb-mcp-server.
"""R2-honeycomb-ops, proved by tests that can fail.

The vote half of R2 is already proved in tests/test_council.py (a trade needs a
majority, a code change needs 75%, an open or vetoed trade is refused). This
file adds the one part of R2 that had no test: the rule that each cell defines
its own verification checkpoint, and that a checkpoint which cannot fail is a
defect, not a green.

Ledger half: this repo holds SQL and the vote function, not the ledger reader,
so "sent with no fee row reports no money moved" has no code here to test. It is
reported untested in docs/skills/rule-tests.json.

Architect: Vinny (Founder & CTO / vinnieboy707).
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCRIPT = os.path.join(ROOT, "scripts", "check_checkpoints.py")

spec = importlib.util.spec_from_file_location("check_checkpoints", SCRIPT)
checkpoints = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checkpoints)


def row(cmd, state="live"):
    return {"cell": "CELL TEST", "state": state,
            "checkpoint": {"kind": "command", "cmd": cmd}}


class TestCheckpointThatCannotFail(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()

    def tearDown(self):
        for name in os.listdir(self.root):
            os.remove(os.path.join(self.root, name))
        os.rmdir(self.root)

    def test_a_trivial_command_is_a_defect_not_a_green(self):
        result = checkpoints.run_row(row("true"), self.root)
        self.assertIs(result["ok"], False)
        self.assertEqual(result["code"], "cannot_fail")

    def test_the_shell_no_op_and_a_zero_sleep_are_defects_too(self):
        for cmd in (":", "exit 0", "sleep 0"):
            result = checkpoints.run_row(row(cmd), self.root)
            self.assertIs(result["ok"], False, cmd)
            self.assertEqual(result["code"], "cannot_fail", cmd)

    def test_a_real_checkpoint_still_passes(self):
        result = checkpoints.run_row(
            row("python3 -c \"print('ok')\""), self.root)
        self.assertIs(result["ok"], True)
        self.assertEqual(result["code"], "ok")

    def test_the_real_config_carries_no_trivial_checkpoint(self):
        path = os.path.join(ROOT, "config", "checkpoints.json")
        with open(path, "r", encoding="utf-8") as handle:
            config = json.load(handle)
        offenders = []
        for entry in config["checkpoints"]:
            checkpoint = entry.get("checkpoint") or {}
            cmd = str(checkpoint.get("cmd") or "").strip()
            if " ".join(cmd.split()) in checkpoints.CANNOT_FAIL:
                offenders.append(entry.get("cell"))
        self.assertEqual(offenders, [], "a cell's checkpoint cannot fail")


if __name__ == "__main__":
    unittest.main()
