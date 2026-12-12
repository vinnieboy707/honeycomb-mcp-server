#!/usr/bin/env python3
"""CELL SUPABASE — ask the database what it really has, and write it down.

Five questions, five answers, no memory:

    1. every table, with row level security on or off
    2. every table grant held by anon and authenticated
    3. every function anon may execute, and whether it writes
    4. every trigger
    5. every policy

Exit 1 when:
    * a table has row level security off
    * anon or authenticated holds a table grant
    * a function that writes is executable by anon

That last rule is the one that catches a hole like a secret writer being
reachable by anon: a function that writes, given to the public role.

Standard library only. `--dsn postgres://...` runs psql. `--snapshot file.json`
reads a saved answer, so the rules can be tested where Postgres is not
available. The rules live in `audit()`, not in the SQL.

Usage:
    python3 scripts/supabase_audit.py --dsn postgres://... --write audit.json
    python3 scripts/supabase_audit.py --snapshot audit.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from typing import Any, Dict, List, Optional

EXIT_OK = 0
EXIT_RED = 1
EXIT_UNUSABLE = 2

WRITES = re.compile(
    r"\b(insert\s+into|update\s+[\w.\"]+\s+set|delete\s+from|truncate\s+|create\s+|alter\s+|drop\s+)",
    re.I,
)

TABLES = """
select c.relname as table_name, c.relrowsecurity as rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname
"""

GRANTS = """
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
order by table_name, grantee, privilege_type
"""

FUNCTIONS = """
select p.proname as function_name, pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_functiondef(p.oid) as source
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')
order by p.proname
"""

TRIGGERS = """
select t.tgname as trigger_name, c.relname as table_name
from pg_trigger t join pg_class c on c.oid = t.tgrelid
where not t.tgisinternal order by c.relname, t.tgname
"""

POLICIES = """
select schemaname, tablename, policyname, roles, cmd
from pg_policies where schemaname = 'public' order by tablename, policyname
"""


def snapshot(runner: Any) -> Dict[str, Any]:
    """Ask the five questions. One dict, easy to write down."""
    facts: Dict[str, Any] = {"tables": [], "grants": [], "functions": [], "triggers": [], "policies": []}
    facts["tables"] = [
        {"table_name": row["table_name"], "rls": bool(row["rls"])} for row in runner.query(TABLES)
    ]
    facts["grants"] = [
        {"table_name": row["table_name"], "grantee": row["grantee"], "privilege": row["privilege_type"]}
        for row in runner.query(GRANTS)
    ]
    functions = []
    for row in runner.query(FUNCTIONS):
        source = str(row.get("source") or "")
        functions.append(
            {
                "function_name": row["function_name"],
                "arguments": str(row.get("arguments") or ""),
                "writes": bool(WRITES.search(source)),
            }
        )
    facts["functions"] = functions
    facts["triggers"] = [
        {"trigger_name": row["trigger_name"], "table_name": row["table_name"]}
        for row in runner.query(TRIGGERS)
    ]
    facts["policies"] = [
        {
            "table_name": row["tablename"],
            "policy_name": row["policyname"],
            "roles": row.get("roles"),
            "command": row.get("cmd"),
        }
        for row in runner.query(POLICIES)
    ]
    return facts


def audit(facts: Dict[str, Any]) -> List[Dict[str, str]]:
    """The three rules. A finding is a failure, not a warning."""
    findings: List[Dict[str, str]] = []

    for table in facts.get("tables", []):
        if not table.get("rls"):
            findings.append(
                {"code": "rls_off", "target": table["table_name"], "why": "row level security is off"}
            )

    for grant in facts.get("grants", []):
        if grant.get("grantee") in ("anon", "authenticated"):
            findings.append(
                {
                    "code": "table_grant",
                    "target": "{} to {}".format(grant["table_name"], grant["grantee"]),
                    "why": "{} holds {}".format(grant["grantee"], grant.get("privilege", "")),
                }
            )

    for function in facts.get("functions", []):
        if function.get("writes"):
            findings.append(
                {
                    "code": "anon_writes",
                    "target": function["function_name"],
                    "why": "a writing function is executable by anon",
                }
            )

    return findings


def summary(facts: Dict[str, Any], findings: List[Dict[str, str]]) -> str:
    tables = facts.get("tables", [])
    return "\n".join(
        [
            "tables: {}".format(len(tables)),
            "tables with rls off: {}".format(sum(1 for t in tables if not t.get("rls"))),
            "table grants to anon or authenticated: {}".format(len(facts.get("grants", []))),
            "functions executable by anon: {}".format(len(facts.get("functions", []))),
            "writing functions executable by anon: {}".format(
                sum(1 for f in facts.get("functions", []) if f.get("writes"))
            ),
            "triggers: {}".format(len(facts.get("triggers", []))),
            "policies: {}".format(len(facts.get("policies", []))),
            "findings: {}".format(len(findings)),
        ]
    )


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Audit the database.")
    parser.add_argument("--dsn", default=None)
    parser.add_argument("--snapshot", default=None, help="read a saved answer")
    parser.add_argument("--write", default=None, help="save the answer here")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    if args.snapshot:
        try:
            with open(args.snapshot, "r", encoding="utf-8") as handle:
                facts = json.load(handle)
        except (OSError, ValueError) as error:
            print("FAIL cannot read snapshot: {}".format(error))
            return EXIT_UNUSABLE
    else:
        try:
            sys.path.insert(0, "scripts")
            from supabase_migrate import runner_from  # noqa: PLC0415 - one import, one path
        except ImportError as error:
            print("FAIL {}".format(error))
            return EXIT_UNUSABLE
        try:
            facts = snapshot(runner_from(args.dsn))
        except (RuntimeError, OSError, ValueError) as error:
            print("FAIL {}".format(error))
            return EXIT_RED

    findings = audit(facts)
    if args.write:
        with open(args.write, "w", encoding="utf-8") as handle:
            json.dump(facts, handle, indent=2, sort_keys=True)
        print("wrote {}".format(args.write))

    if args.json:
        print(json.dumps({"summary": summary(facts, findings).splitlines(), "findings": findings}, indent=2))
    else:
        print(summary(facts, findings))
        for finding in findings:
            print("FAIL {:<12} {:<40} {}".format(finding["code"], finding["target"], finding["why"]))

    return EXIT_RED if findings else EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
