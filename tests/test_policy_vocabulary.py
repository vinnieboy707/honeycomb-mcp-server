# PURPOSE: Test file that checks test policy vocabulary for honeycomb-mcp-server.
"""Vocabulary and policy enforcement tests for honeycomb-mcp-server.

Every docs/VOCABULARY.md term must carry a plain meaning and an enforcer; every
relay-worker/GLOSSARY.md word must carry a plain meaning; every relay-worker
POLICY.md rule must cite a test file that exists. Checks are given broken inputs
so they can themselves fail.
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import re
import shutil
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOCAB = os.path.join(ROOT, "docs", "VOCABULARY.md")
GLOSSARY = os.path.join(ROOT, "relay-worker", "GLOSSARY.md")
POLICY = os.path.join(ROOT, "relay-worker", "POLICY.md")
GOVERNANCE = os.path.join(ROOT, "scripts", "check_governance.py")


def load_governance():
    spec = importlib.util.spec_from_file_location("check_governance", GOVERNANCE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_governance(root: str):
    """Run the real governance checker against a root; return (exit code, output)."""
    module = load_governance()
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = module.main(["--root", root])
    return code, out.getvalue()


def read_text(path: str) -> str:
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def vocab_errors(text: str):
    errors = []
    rows = [line for line in text.splitlines() if line.startswith("| **")]
    if not rows:
        errors.append("no vocabulary rows found")
    for line in rows:
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 3:
            errors.append("{}: missing meaning or enforcer".format(cells[0]))
            continue
        if not cells[1].strip(". "):
            errors.append("{}: plain meaning missing".format(cells[0]))
        enforcer = cells[-1]
        if not enforcer.strip(". "):
            errors.append("{}: enforcer is not named".format(cells[0]))
    if "## Banned phrases" not in text:
        errors.append("Banned phrases section missing")
    return errors


def glossary_errors(text: str):
    errors = []
    rows = [line for line in text.splitlines() if line.startswith("| ") and "---" not in line and "Word" not in line]
    if len(rows) < 5:
        errors.append("fewer than 5 glossary rows")
    for line in rows:
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) != 2 or not cells[0] or not cells[1]:
            errors.append("bad glossary row: {}".format(line[:40]))
    return errors


def policy_errors(text: str, root: str):
    errors = []
    if not re.search(r"^Source:", text, re.M):
        errors.append("policy has no named source")
    blocks = list(re.finditer(r"(?ms)^R(\d+)\.\s*(.*?)(?=^R\d+\.|^## )", text))
    if not blocks:
        errors.append("no rules found")
    table_rows = dict(re.findall(r"^\| R(\d+) \| ([^\n]*)\|[^\n]*\|", text, re.M))
    for match in blocks:
        number, body = match.group(1), match.group(2)
        row = table_rows.get(number, "")
        if number not in table_rows:
            errors.append("R{}: has no enforcement row".format(number))
            continue
        cites = re.findall(r"`?(test/[A-Za-z0-9_.-]+\.mjs)`?", body + " " + row)
        for rel in cites:
            if not os.path.isfile(os.path.join(root, "relay-worker", rel)):
                errors.append("R{}: cited test {} does not exist".format(number, rel))
    return errors


class TestVocabularyAndPolicy(unittest.TestCase):
    def test_vocabulary_terms_have_plain_meaning_and_enforcer(self):
        self.assertEqual(vocab_errors(read_text(VOCAB)), [])

    def test_vocabulary_check_fails_on_a_row_without_enforcer(self):
        broken = "## Banned phrases\n| Word | Means exactly this | Enforced by |\n| --- | --- | --- |\n| **Thing** | something |  |\n"
        self.assertTrue(vocab_errors(broken))

    def test_relay_glossary_words_all_have_a_meaning(self):
        self.assertEqual(glossary_errors(read_text(GLOSSARY)), [])

    def test_glossary_check_fails_on_an_empty_meaning(self):
        broken = "| Word | Means here |\n| --- | --- |\n" + "| A |  |\n" * 5
        self.assertTrue(glossary_errors(broken))

    def test_relay_policy_names_its_source_and_every_cited_test_exists(self):
        self.assertEqual(policy_errors(read_text(POLICY), ROOT), [])

    def test_policy_check_fails_on_a_missing_test_file(self):
        broken = "Source: test\nR1. Rule citing `test/no-such-test.mjs`.\n\n## Table\n| Rule | Enforced by | Fails when |\n| --- | --- | --- |\n| R1 | `test/no-such-test.mjs` | x |\n"
        errors = policy_errors(broken, ROOT)
        self.assertTrue(errors)
        self.assertIn("does not exist", errors[0])

    def test_policy_check_fails_when_source_is_missing(self):
        broken = "R1. Rule.\n"
        errors = policy_errors(broken, ROOT)
        self.assertIn("policy has no named source", errors)

    def test_every_docs_page_is_linked_from_the_index_or_readme(self):
        linked = read_text(os.path.join(ROOT, "docs", "INDEX.md")) + "\n" + read_text(os.path.join(ROOT, "README.md"))
        missing = [name for name in sorted(os.listdir(os.path.join(ROOT, "docs")))
                   if name.endswith(".md") and name != "INDEX.md" and name not in linked]
        self.assertEqual(missing, [])



class TestStrictCompleteRule(unittest.TestCase):
    """A thing is complete only when its full check ran on the current code, exited 0,
    every test passed, and strict lint, strict TypeScript and strict Python were clean
    (each where used). Each test removes one clause from a scratch copy and proves the
    real checker refuses the claim."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="complete-rule-")
        shutil.copytree(os.path.join(ROOT, "docs"), os.path.join(self.root, "docs"),
                        ignore=shutil.ignore_patterns("*.json", "*.html"))

    def tearDown(self):
        shutil.rmtree(self.root)

    def edit(self, name, old, new):
        path = os.path.join(self.root, "docs", name)
        with open(path, encoding="utf-8") as handle:
            text = handle.read()
        self.assertIn(old, text, "fixture must contain the text it replaces")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(text.replace(old, new, 1))

    def test_the_real_docs_pass_the_governance_check(self):
        code, output = run_governance(self.root)
        self.assertEqual(code, 0, output)

    def test_complete_definition_without_strict_typescript_fails(self):
        self.edit("VOCABULARY.md", "strict TypeScript clean", "types clean")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("**Complete** definition is missing the strict clause 'strict TypeScript'", output)

    def test_complete_definition_without_exited_zero_fails(self):
        self.edit("VOCABULARY.md", "exited 0, and showed every test passed", "finished, and showed every test passed")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("**Complete** definition is missing the strict clause 'exited 0'", output)

    def test_complete_definition_without_strict_lint_fails(self):
        self.edit("VOCABULARY.md", "strict lint clean, ", "")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("**Complete** definition is missing the strict clause 'strict lint'", output)

    def test_complete_definition_without_strict_python_fails(self):
        self.edit("VOCABULARY.md", "strict Python clean", "python clean")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("**Complete** definition is missing the strict clause 'strict Python'", output)

    def test_components_complete_status_definition_without_strict_python_fails(self):
        self.edit("COMPONENTS.md", "strict Python clean", "python clean")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("COMPONENTS: `complete` status definition is missing the strict clause 'strict Python'", output)

    def test_complete_component_row_without_a_date_fails(self):
        self.edit("COMPONENTS.md", "`complete` 2026-12-12", "`complete`")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("complete without a date", output)

    def test_complete_component_row_without_check_evidence_fails(self):
        self.edit("COMPONENTS.md", "Read back: 4 tables, RLS on, 0 table grants to anon", "seen by eye")
        code, output = run_governance(self.root)
        self.assertEqual(code, 1)
        self.assertIn("complete without check evidence in the Verify cell", output)


if __name__ == "__main__":
    unittest.main()
