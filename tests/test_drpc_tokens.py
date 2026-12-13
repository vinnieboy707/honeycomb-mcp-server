"""scripts/troubleshooting/check_drpc_tokens.py — names only, honest exit code."""

import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "scripts", "troubleshooting", "check_drpc_tokens.py")

ALL_FOUR = (
    "DRPC_STATISTICS_TOKEN=stat-value-0001\n"
    "DRPC_KEYS_TOKEN=keys-value-0002\n"
    "DRPC_NODECORE_TOKEN=node-value-0003\n"
    "DRPC_NODECORE_OWNER_ID=owner-0004\n"
)
TEMPLATE = (
    "DRPC_STATISTICS_TOKEN=\n"
    "DRPC_KEYS_TOKEN=\n"
    "DRPC_NODECORE_TOKEN=\n"
    "DRPC_NODECORE_OWNER_ID=\n"
)


class CheckDrpcTokensTest(unittest.TestCase):
    def run_script(self, text, line=True):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "honeycomb.env")
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(text)
            os.chmod(path, 0o600)
            env = {k: v for k, v in os.environ.items() if not k.startswith("DRPC_")}
            env["HONEYCOMB_ENV_FILE"] = path
            args = [sys.executable, SCRIPT] + (["--line"] if line else [])
            return subprocess.run(args, capture_output=True, text=True, env=env, cwd=ROOT)

    def test_all_four_reports_ok_and_exits_zero(self):
        result = self.run_script(ALL_FOUR)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(result.stdout.startswith("ok|"), result.stdout)
        for name in ("DRPC_STATISTICS_TOKEN", "DRPC_KEYS_TOKEN",
                     "DRPC_NODECORE_TOKEN", "DRPC_NODECORE_OWNER_ID"):
            self.assertIn(name, result.stdout)

    def test_empty_template_lists_all_four_as_missing(self):
        result = self.run_script(TEMPLATE)
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("missing|"), result.stdout)
        self.assertEqual(len(result.stdout.strip().split("|")[1].split()), 4)

    def test_partial_names_only_the_missing_ones(self):
        text = ALL_FOUR.replace("DRPC_KEYS_TOKEN=keys-value-0002", "DRPC_KEYS_TOKEN=")
        result = self.run_script(text)
        self.assertEqual(result.returncode, 1)
        self.assertIn("DRPC_KEYS_TOKEN", result.stdout)
        self.assertNotIn("DRPC_STATISTICS_TOKEN", result.stdout)

    def test_no_value_is_ever_printed(self):
        for line_mode in (True, False):
            result = self.run_script(ALL_FOUR, line=line_mode)
            for value in ("stat-value-0001", "keys-value-0002",
                          "node-value-0003", "owner-0004"):
                self.assertNotIn(value, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
