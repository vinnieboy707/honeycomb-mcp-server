"""Tests for the two CELL SUPABASE tools.

What ran where: these tests run against a temporary sqlite file or a saved
snapshot dict. None of them opens a real Postgres database. The Postgres
SQL was run against cgahfflzotplqsanetbb through the Supabase connector by the
agent, not by this file. The tests prove the rules: a drift stops an apply,
an unapplied file fails a check, a table with row level security off fails
the audit, an anon grant fails it, a writing function given to anon fails it.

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


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


migrate = load("supabase_migrate", "scripts/supabase_migrate.py")
audit_mod = load("supabase_audit", "scripts/supabase_audit.py")


class FakeLog:
    def __init__(self):
        self.rows = []

    def log(self, message, **kwargs):
        self.rows.append({"message": message, **kwargs})
        return len(self.rows)


class TestMigrations(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.mkdtemp()
        self.sql = os.path.join(self.directory, "sql")
        os.makedirs(self.sql)
        self.db = os.path.join(self.directory, "db.sqlite")
        self.runner = migrate.SqliteRunner(self.db)
        self.runner.execute(
            "create table if not exists schema_migrations ("
            " name text primary key, sha256 text not null,"
            " applied_at text, applied_by text not null)"
        )

    def tearDown(self):
        for base, dirs, files in os.walk(self.directory, topdown=False):
            for name in files:
                os.remove(os.path.join(base, name))
            for name in dirs:
                os.rmdir(os.path.join(base, name))
        os.rmdir(self.directory)

    def write(self, name, body):
        with open(os.path.join(self.sql, name), "w", encoding="utf-8") as handle:
            handle.write(body)

    def test_an_unapplied_file_fails_the_check(self):
        self.write("001_a.sql", "select 1;")
        state = migrate.check(self.runner, self.sql)
        self.assertFalse(state["ok"])
        self.assertEqual(state["unapplied"], ["001_a.sql"])

    def test_apply_writes_one_row_and_one_log_line_per_file(self):
        self.write("001_a.sql", "select 1;")
        self.write("002_b.sql", "select 2;")
        log = FakeLog()
        state = migrate.apply(self.runner, self.sql, log=log)
        self.assertTrue(state["ok"])
        self.assertEqual(state["applied_now"], ["001_a.sql", "002_b.sql"], "name order")
        self.assertEqual(len(log.rows), 2)
        self.assertEqual(log.rows[0]["rule_id"], "supabase.migrate")
        self.assertTrue(migrate.check(self.runner, self.sql)["ok"])

    def test_a_second_apply_does_nothing(self):
        self.write("001_a.sql", "select 1;")
        migrate.apply(self.runner, self.sql)
        state = migrate.apply(self.runner, self.sql)
        self.assertEqual(state["applied_now"], [])

    def test_a_changed_hash_fails_the_check(self):
        self.write("001_a.sql", "select 1;")
        migrate.apply(self.runner, self.sql)
        self.write("001_a.sql", "select 1; -- edited after apply\n")
        state = migrate.check(self.runner, self.sql)
        self.assertFalse(state["ok"])
        self.assertEqual(len(state["drifted"]), 1)
        self.assertNotEqual(state["drifted"][0]["applied"], state["drifted"][0]["on_disk"])

    def test_a_drift_stops_the_apply_hard(self):
        self.write("001_a.sql", "select 1;")
        migrate.apply(self.runner, self.sql)
        self.write("001_a.sql", "select 1; -- edited\n")
        self.write("002_b.sql", "select 2;")
        state = migrate.apply(self.runner, self.sql)
        self.assertFalse(state["ok"])
        self.assertEqual(state["code"], "drift")
        self.assertEqual(state["applied_now"], [], "nothing is applied on a drift")
        self.assertEqual(migrate.check(self.runner, self.sql)["unapplied"], ["002_b.sql"])

    def test_a_missing_migration_table_is_a_failure_not_an_empty_set(self):
        bare = migrate.SqliteRunner(os.path.join(self.directory, "bare.sqlite"))
        with self.assertRaises(RuntimeError) as caught:
            migrate.applied_rows(bare)
        self.assertIn("no_migration_table", str(caught.exception))

    def test_the_cli_exits_one_when_a_file_is_unapplied(self):
        self.write("001_a.sql", "select 1;")
        self.assertEqual(
            migrate.main(["check", "--dsn", "sqlite:" + self.db, "--dir", self.sql]), 1
        )

    def test_the_cli_exits_zero_when_all_is_applied(self):
        self.write("001_a.sql", "select 1;")
        self.assertEqual(
            migrate.main(["apply", "--dsn", "sqlite:" + self.db, "--dir", self.sql]), 0
        )
        self.assertEqual(
            migrate.main(["check", "--dsn", "sqlite:" + self.db, "--dir", self.sql]), 0
        )


class TestAuditRules(unittest.TestCase):
    def facts(self, tables=None, grants=None, functions=None):
        return {
            "tables": tables or [],
            "grants": grants or [],
            "functions": functions or [],
            "triggers": [],
            "policies": [],
        }

    def test_a_clean_database_has_no_findings(self):
        facts = self.facts(
            tables=[{"table_name": "t", "rls": True}],
            functions=[{"function_name": "f", "arguments": "", "writes": False}],
        )
        self.assertEqual(audit_mod.audit(facts), [])

    def test_a_table_with_rls_off_is_a_finding(self):
        findings = audit_mod.audit(self.facts(tables=[{"table_name": "t", "rls": False}]))
        self.assertEqual([f["code"] for f in findings], ["rls_off"])

    def test_an_anon_table_grant_is_a_finding(self):
        findings = audit_mod.audit(
            self.facts(grants=[{"table_name": "t", "grantee": "anon", "privilege": "SELECT"}])
        )
        self.assertEqual([f["code"] for f in findings], ["table_grant"])

    def test_an_authenticated_table_grant_is_a_finding(self):
        findings = audit_mod.audit(
            self.facts(grants=[{"table_name": "t", "grantee": "authenticated", "privilege": "INSERT"}])
        )
        self.assertEqual([f["code"] for f in findings], ["table_grant"])

    def test_an_anon_writing_function_is_a_finding(self):
        findings = audit_mod.audit(
            self.facts(functions=[{"function_name": "cell_secret_set", "arguments": "", "writes": True}])
        )
        self.assertEqual([f["code"] for f in findings], ["anon_writes"])

    def test_a_writing_function_is_detected_from_its_source(self):
        self.assertTrue(audit_mod.WRITES.search("begin insert into public.t values (1); end"))
        self.assertTrue(audit_mod.WRITES.search("BEGIN UPDATE public.t SET a = 1; END"))
        self.assertFalse(audit_mod.WRITES.search("begin return 1; end"))

    def test_the_summary_counts_what_it_found(self):
        facts = self.facts(
            tables=[{"table_name": "a", "rls": True}, {"table_name": "b", "rls": False}],
            grants=[{"table_name": "b", "grantee": "anon", "privilege": "SELECT"}],
        )
        text = audit_mod.summary(facts, audit_mod.audit(facts))
        self.assertIn("tables: 2", text)
        self.assertIn("tables with rls off: 1", text)
        self.assertIn("table grants to anon or authenticated: 1", text)
        self.assertIn("findings: 2", text, "rls off and the grant are two findings")

    def test_the_cli_exits_one_on_a_finding_and_zero_when_clean(self):
        directory = tempfile.mkdtemp()
        try:
            bad = os.path.join(directory, "bad.json")
            good = os.path.join(directory, "good.json")
            with open(bad, "w", encoding="utf-8") as handle:
                json.dump(self.facts(tables=[{"table_name": "t", "rls": False}]), handle)
            with open(good, "w", encoding="utf-8") as handle:
                json.dump(self.facts(tables=[{"table_name": "t", "rls": True}]), handle)
            self.assertEqual(audit_mod.main(["--snapshot", bad]), 1)
            self.assertEqual(audit_mod.main(["--snapshot", good]), 0)
        finally:
            for name in os.listdir(directory):
                os.remove(os.path.join(directory, name))
            os.rmdir(directory)

    def test_a_missing_snapshot_is_not_a_pass(self):
        self.assertEqual(audit_mod.main(["--snapshot", "/tmp/none-such-file-9f3a.json"]), 2)


class TestTheRealTree(unittest.TestCase):
    def test_every_sql_file_in_the_repo_gets_a_migration_row_named_after_it(self):
        directory = os.path.join(ROOT, migrate.SQL_DIR)
        if not os.path.isdir(directory):
            self.skipTest("supabase/sql is not in this checkout")
        names = [row["name"] for row in migrate.migrations(directory)]
        self.assertIn("000_migrations.sql", names)
        self.assertEqual(names, sorted(names), "apply order is name order")

    def test_the_migration_table_revokes_anon(self):
        path = os.path.join(ROOT, migrate.SQL_DIR, "000_migrations.sql")
        if not os.path.exists(path):
            self.skipTest("000_migrations.sql is not in this checkout")
        with open(path, "r", encoding="utf-8") as handle:
            body = handle.read()
        self.assertIn("enable row level security", body)
        self.assertIn("revoke all on public.schema_migrations from anon, authenticated", body)


if __name__ == "__main__":
    unittest.main()
