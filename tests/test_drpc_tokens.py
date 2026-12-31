# PURPOSE: Test file that checks test drpc tokens for honeycomb-mcp-server.
"""scripts/troubleshooting/check_drpc_tokens.py — names only, honest exit code."""

import importlib.util
import os
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
SCRIPT = os.path.join(ROOT, "scripts", "troubleshooting", "check_drpc_tokens.py")
INSTALL = os.path.join(ROOT, "install.sh")


def read_source(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def load_check_script():
    """Import the script as a module, so its CREDENTIALS table can be read."""
    spec = importlib.util.spec_from_file_location("check_drpc_tokens", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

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


class CredentialNamesInStepTest(unittest.TestCase):
    """One source of names: honeycomb/drpc.py.

    A rename there must not leave a stale list in check_drpc_tokens.py or in
    install.sh. The script takes its four names from honeycomb.drpc, and the
    installer takes its names from the script, so these tests read both files
    and compare them with the module.
    """

    def setUp(self):
        from honeycomb import drpc
        self.drpc = drpc
        self.names = (drpc.ENV_STATISTICS, drpc.ENV_KEYS, drpc.ENV_NODECORE, drpc.ENV_OWNER)
        self.kinds = ("statistics", "keys", "nodecore", "owner_id")

    def test_drpc_module_defines_four_distinct_drpc_names(self):
        self.assertEqual(len(set(self.names)), 4, self.names)
        for name in self.names:
            self.assertTrue(name.startswith("DRPC_"), name)

    def test_presence_reports_one_key_per_name(self):
        self.assertEqual(tuple(self.drpc.presence()), self.kinds)

    def test_check_script_takes_the_same_four_names(self):
        module = load_check_script()
        self.assertEqual([key for key, _name in module.CREDENTIALS], list(self.kinds))
        self.assertEqual([name for _key, name in module.CREDENTIALS], list(self.names))

    def test_check_script_hardcodes_no_name(self):
        found = set(re.findall(r"DRPC_[A-Z0-9_]+", read_source(SCRIPT)))
        self.assertEqual(found, set(),
                         "check_drpc_tokens.py must import the names from honeycomb/drpc.py, "
                         "not repeat them: {}".format(sorted(found)))

    def test_env_template_uses_the_drpc_names(self):
        """The template the installer writes is where the values go. A rename
        there would leave the user pasting into the wrong name forever."""
        from honeycomb.envfile import TEMPLATE
        found = set(re.findall(r"DRPC_[A-Z0-9_]+", TEMPLATE))
        self.assertEqual(found, set(self.names),
                         "the env template and honeycomb/drpc.py disagree: {}".format(
                             sorted(found ^ set(self.names))))

    def test_installer_asks_the_script_and_names_nothing_else(self):
        source = read_source(INSTALL)
        self.assertIn("check_drpc_tokens.py", source,
                      "install.sh must read the credential state from the script")
        found = set(re.findall(r"DRPC_[A-Z0-9_]+", source))
        self.assertTrue(found <= set(self.names),
                        "install.sh names a dRPC variable that honeycomb/drpc.py does not "
                        "know: {}".format(sorted(found - set(self.names))))


if __name__ == "__main__":
    unittest.main()
