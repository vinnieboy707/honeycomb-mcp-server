"""scripts/run_chaos_suite.py must fail when a scenario cannot run.

Readiness R-REL-5 (ledger final-pass-chaos-suite-tool-cannot-break): python
exits 2 when it cannot open a script, and the runner used to count every exit 2
as SKIP, so deleting a scenario left the suite green. These tests run the real
runner's main() against tiny real scenario scripts written to a temp folder
(no stand-in for the runner itself).
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import tempfile
import textwrap
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_runner():
    spec = importlib.util.spec_from_file_location(
        "run_chaos_suite", os.path.join(ROOT, "scripts", "run_chaos_suite.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_script(folder: str, name: str, body: str) -> str:
    path = os.path.join(folder, name)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(textwrap.dedent(body))
    return path


class ChaosSuiteCanFail(unittest.TestCase):
    def setUp(self) -> None:
        self.runner = load_runner()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def run_suite(self, suite):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = self.runner.main(suite)
        return code, out.getvalue()

    def test_missing_scenario_script_fails_the_suite(self) -> None:
        ok = write_script(self.tmp.name, "ok.py", "import sys\nsys.exit(0)\n")
        missing = os.path.join(self.tmp.name, "deleted_scenario.py")
        code, out = self.run_suite([("ok", [ok]), ("gone", [missing])])
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"gone\s+FAIL")
        self.assertIn("1 scenario(s) failed", out)

    def test_exit_2_without_skip_line_fails(self) -> None:
        crash = write_script(self.tmp.name, "crash.py", "import sys\nsys.exit(2)\n")
        code, out = self.run_suite([("crash", [crash])])
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"crash\s+FAIL")

    def test_scenario_that_says_skip_is_skipped(self) -> None:
        skip = write_script(self.tmp.name, "skip.py",
                            "import sys\nprint('RESULT: SKIP — port held')\nsys.exit(2)\n")
        code, out = self.run_suite([("held", [skip])])
        self.assertEqual(code, 0, out)
        self.assertRegex(out, r"held\s+SKIP")

    def test_all_pass_is_green(self) -> None:
        ok = write_script(self.tmp.name, "ok.py", "print('RESULT: PASS')\n")
        code, out = self.run_suite([("ok", [ok])])
        self.assertEqual(code, 0, out)
        self.assertIn("0 scenario(s) failed", out)

    def test_verdict_for_rules(self) -> None:
        verdict_for = self.runner.verdict_for
        self.assertEqual(verdict_for(0, "", True), "PASS")
        self.assertEqual(verdict_for(2, "RESULT: SKIP — held", True), "SKIP")
        self.assertEqual(verdict_for(2, "can't open file", True), "FAIL")
        self.assertEqual(verdict_for(0, "", False), "FAIL")
        self.assertEqual(verdict_for(1, "RESULT: SKIP", True), "FAIL")

    def test_real_suite_lists_scripts_that_exist(self) -> None:
        for name, script in self.runner.SUITE:
            self.assertTrue(os.path.isfile(os.path.join(ROOT, script[0])), name)


if __name__ == "__main__":
    unittest.main()
