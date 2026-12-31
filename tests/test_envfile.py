# PURPOSE: Test file that checks test envfile for honeycomb-mcp-server.
"""Tests for the env-file loader. Standard library unittest only.

No real token and no real file outside a temp directory is used:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from honeycomb.envfile import (                              # noqa: E402
    ENV_FILE_VAR,
    EnvFileError,
    default_paths,
    describe,
    ensure_env_file,
    load_env_file,
    parse_env_text,
)

SECRET = "secret-token-value-9876"


class TestParser(unittest.TestCase):
    def test_basic_export_quotes_comments(self):
        text = (
            "# a comment\n"
            "\n"
            "DRPC_STATISTICS_TOKEN=abc123\n"
            "export DRPC_KEYS_TOKEN=\"quoted value\"\n"
            "DRPC_NODECORE_OWNER_ID='single quoted'\n"
        )
        values, errors = parse_env_text(text)
        self.assertEqual(errors, [])
        self.assertEqual(values["DRPC_STATISTICS_TOKEN"], "abc123")
        self.assertEqual(values["DRPC_KEYS_TOKEN"], "quoted value")
        self.assertEqual(values["DRPC_NODECORE_OWNER_ID"], "single quoted")

    def test_hash_inside_value_is_kept(self):
        values, errors = parse_env_text("TOKEN=ab#cd\n")
        self.assertEqual(errors, [])
        self.assertEqual(values["TOKEN"], "ab#cd")

    def test_bad_lines_are_reported_without_values(self):
        values, errors = parse_env_text("NOT_A_PAIR\n1BAD=x\nGOOD=ok\n")
        self.assertEqual(len(errors), 2)
        self.assertIn("line 1", errors[0])
        self.assertIn("line 2", errors[1])
        self.assertEqual(values, {"GOOD": "ok"})

    def test_empty_value_is_empty(self):
        values, errors = parse_env_text("DRPC_KEYS_TOKEN=\n")
        self.assertEqual(errors, [])
        self.assertEqual(values["DRPC_KEYS_TOKEN"], "")


class EnvFileCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = self.tmp.name
        self.path = os.path.join(self.dir, "honeycomb.env")
        self.addCleanup(os.environ.pop, ENV_FILE_VAR, None)

    def write(self, text: str, mode: int = 0o600) -> str:
        with open(self.path, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.chmod(self.path, mode)
        return self.path


class TestLoad(EnvFileCase):
    def test_loads_into_environ_and_reports_names_only(self):
        self.write("DRPC_STATISTICS_TOKEN={}\nDRPC_KEYS_TOKEN={}\n".format(SECRET, SECRET))
        env: dict = {}
        report = load_env_file(self.path, environ=env)
        self.assertTrue(report["loaded"])
        self.assertEqual(report["path"], self.path)
        self.assertEqual(env["DRPC_STATISTICS_TOKEN"], SECRET)
        self.assertEqual(sorted(report["keys_set"]),
                         ["DRPC_KEYS_TOKEN", "DRPC_STATISTICS_TOKEN"])
        rendered = json.dumps(report)
        self.assertNotIn(SECRET, rendered)
        self.assertEqual(report["mode"], "0600")
        self.assertEqual(report["warnings"], [])

    def test_existing_environment_wins(self):
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET))
        env = {"DRPC_KEYS_TOKEN": "already-set"}
        report = load_env_file(self.path, environ=env)
        self.assertEqual(env["DRPC_KEYS_TOKEN"], "already-set")
        self.assertEqual(report["keys_kept"], ["DRPC_KEYS_TOKEN"])
        self.assertEqual(report["keys_set"], [])

    def test_override_replaces_existing(self):
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET))
        env = {"DRPC_KEYS_TOKEN": "already-set"}
        report = load_env_file(self.path, environ=env, override=True)
        self.assertEqual(env["DRPC_KEYS_TOKEN"], SECRET)
        self.assertEqual(report["keys_set"], ["DRPC_KEYS_TOKEN"])

    def test_empty_value_is_not_set(self):
        self.write("DRPC_KEYS_TOKEN=\n")
        env: dict = {}
        report = load_env_file(self.path, environ=env)
        self.assertNotIn("DRPC_KEYS_TOKEN", env)
        self.assertEqual(report["keys_empty"], ["DRPC_KEYS_TOKEN"])

    def test_missing_explicit_path_reports_and_sets_nothing(self):
        env: dict = {}
        report = load_env_file(os.path.join(self.dir, "nope.env"), environ=env)
        self.assertIsNone(report["loaded"])
        self.assertEqual(env, {})
        self.assertTrue(report["errors"])

    def test_group_readable_file_warns(self):
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET), mode=0o644)
        report = load_env_file(self.path, environ={})
        self.assertTrue(any("chmod 600" in w for w in report["warnings"]))
        self.assertNotIn(SECRET, json.dumps(report))

    def test_env_file_var_is_used_by_default_order(self):
        os.environ[ENV_FILE_VAR] = self.path
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET))
        env: dict = {}
        report = load_env_file(root=self.dir, environ=env)
        self.assertEqual(report["path"], self.path)
        self.assertEqual(env["DRPC_KEYS_TOKEN"], SECRET)

    def test_repo_dot_env_comes_before_user_config(self):
        paths = default_paths(self.dir)
        self.assertEqual(paths[0], os.path.join(self.dir, ".env"))
        self.assertTrue(paths[1].endswith(os.path.join(".config", "honeycomb", "honeycomb.env")))

    def test_describe_has_no_value(self):
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET))
        line = describe(load_env_file(self.path, environ={}))
        self.assertIn("DRPC_KEYS_TOKEN", line)
        self.assertNotIn(SECRET, line)
        self.assertEqual(describe(None), "none found")


class TestTemplate(EnvFileCase):
    def test_creates_private_file_with_empty_fields(self):
        target = os.path.join(self.dir, "nested", "honeycomb.env")
        result = ensure_env_file(target)
        self.assertTrue(result["created"])
        self.assertEqual(result["mode"], "0600")
        self.assertTrue(os.path.isfile(target))
        self.assertEqual(stat.S_IMODE(os.stat(target).st_mode), 0o600)
        with open(target, "r", encoding="utf-8") as handle:
            text = handle.read()
        for name in ("DRPC_STATISTICS_TOKEN=", "DRPC_KEYS_TOKEN=",
                     "DRPC_NODECORE_TOKEN=", "DRPC_NODECORE_OWNER_ID="):
            self.assertIn(name, text)
        # every credential field is empty in the template
        for line in text.splitlines():
            if line.startswith("DRPC_"):
                self.assertTrue(line.endswith("="), line)

    def test_existing_file_is_never_changed(self):
        self.write("DRPC_KEYS_TOKEN={}\n".format(SECRET))
        result = ensure_env_file(self.path)
        self.assertFalse(result["created"])
        with open(self.path, "r", encoding="utf-8") as handle:
            self.assertIn(SECRET, handle.read())

    def test_unwritable_target_raises(self):
        blocker = self.write("DRPC_KEYS_TOKEN=\n")   # a regular file, not a directory
        with self.assertRaises(EnvFileError):
            ensure_env_file(os.path.join(blocker, "inner.env"))


class TestDrpcReadsEnvFile(EnvFileCase):
    def test_drpc_client_sees_token_from_env_file(self):
        from honeycomb.drpc import StatisticsClient, presence

        self.write("DRPC_STATISTICS_TOKEN={}\n".format(SECRET))
        load_env_file(self.path)
        self.addCleanup(os.environ.pop, "DRPC_STATISTICS_TOKEN", None)
        self.assertTrue(presence()["statistics"])
        self.assertTrue(StatisticsClient().configured)


if __name__ == "__main__":
    unittest.main(verbosity=2)
