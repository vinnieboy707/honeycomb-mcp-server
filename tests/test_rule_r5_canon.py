# PURPOSE: Test file that checks test rule r5 canon for honeycomb-mcp-server.
"""R5-doc-to-policy, proved by tests that can fail.

scripts/check_canon.py is the checker these tests drive. It refuses:
  * a claim row with no URL;
  * a claim row with no date;
  * a blank value that does not say "gives none";
  * a topic whose page records a failed fetch and has no not-fetched.md.

The real canon folder is checked too: it holds no claims.md today, so it passes
with no claims, and the moment one is added this test starts judging it.

Architect: Vinny (Founder & CTO / vinnieboy707).
"""

from __future__ import annotations

import importlib.util
import os
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCRIPT = os.path.join(ROOT, "scripts", "check_canon.py")

spec = importlib.util.spec_from_file_location("check_canon", SCRIPT)
canon = importlib.util.module_from_spec(spec)
spec.loader.exec_module(canon)

HEADER = "| value | source | date |\n| --- | --- | --- |\n"
GOOD = "| 30 bps | https://example.org/fees | 2026-12-13 |\n"


def write(root, topic, name, text):
    folder = os.path.join(root, topic)
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, name), "w", encoding="utf-8") as handle:
        handle.write(text)


class TestClaimRows(unittest.TestCase):
    def test_a_claim_with_its_url_and_date_passes(self):
        self.assertEqual(canon.claim_problems(HEADER + GOOD), [])

    def test_a_claim_without_a_url_fails(self):
        problems = canon.claim_problems(HEADER + "| 30 bps | the docs page | 2026-12-13 |\n")
        self.assertEqual(len(problems), 1)
        self.assertIn("no URL", problems[0][1])

    def test_a_claim_without_a_date_fails(self):
        problems = canon.claim_problems(HEADER + "| 30 bps | https://example.org/fees | |\n")
        self.assertEqual(len(problems), 1)
        self.assertIn("no date", problems[0][1])

    def test_a_missing_value_must_say_gives_none(self):
        blank = canon.claim_problems(
            HEADER + "| | https://example.org/fees | 2026-12-13 |\n")
        self.assertEqual(len(blank), 1)
        self.assertIn("gives none", blank[0][1])
        said = canon.claim_problems(
            HEADER + "| gives none | https://example.org/fees | 2026-12-13 |\n")
        self.assertEqual(said, [])

    def test_prose_and_headers_are_not_claim_rows(self):
        text = "# fees\n\nThe page gives none.\n\n" + HEADER
        self.assertEqual(canon.claim_problems(text), [])


class TestTopics(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()

    def tearDown(self):
        for base, dirs, names in os.walk(self.root, topdown=False):
            for name in names:
                os.remove(os.path.join(base, name))
            for name in dirs:
                os.rmdir(os.path.join(base, name))
        os.rmdir(self.root)

    def test_a_clean_topic_passes(self):
        write(self.root, "base", "claims.md", HEADER + GOOD)
        self.assertEqual(canon.check(self.root), [])

    def test_a_failed_fetch_without_not_fetched_fails(self):
        write(self.root, "base", "claims.md", HEADER + GOOD)
        write(self.root, "base", "02-rpc.md", "The page could not be fetched: 403.\n")
        problems = canon.check(self.root)
        self.assertEqual(len(problems), 1)
        self.assertIn("not-fetched.md", problems[0][1])

    def test_a_failed_fetch_with_not_fetched_passes(self):
        write(self.root, "base", "claims.md", HEADER + GOOD)
        write(self.root, "base", "02-rpc.md", "The page could not be fetched: 403.\n")
        write(self.root, "base", "not-fetched.md", "| url | error |\n| --- | --- |\n")
        self.assertEqual(canon.check(self.root), [])

    def test_the_real_canon_has_no_claim_without_a_source(self):
        folder = os.path.join(ROOT, "canon")
        if not os.path.isdir(folder):
            self.skipTest("this repo holds no canon folder")
        self.assertEqual(canon.check(folder), [])


if __name__ == "__main__":
    unittest.main()
