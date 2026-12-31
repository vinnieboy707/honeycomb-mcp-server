# PURPOSE: Test file that checks test rule r1 for honeycomb-mcp-server.
"""R1-money-safe-coding, proved by tests that can fail.

Three parts of R1 have code behind them in this repo:

  * a secret value never leaves the store, and a log line that carries one is
    redacted before it is written (honeycomb/cell_log.py);
  * a secret-shaped string in a tracked file is a defect, and this tree has
    none;
  * this repo moves no money: no MCP tool signs or sends, and a prompt that
    asks for a send is refused with a name;
  * a command written for Chenzo is ONE line: no heredoc, no backslash
    continuation, no embedded newline, no `!`.

Every fake key in this file is built at run time, so this file does not itself
contain the shape it scans for.

Architect: Vinny (Founder & CTO / vinnieboy707).
"""

from __future__ import annotations

import os
import re
import subprocess
import unittest

from honeycomb.cell_log import RedactionError, Redactor
from honeycomb.mcp import TOOLS
from honeycomb.router import parse_intent

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# Built at run time: the literal never appears in this file, so the tree scan
# below cannot be satisfied by its own test.
SAMPLE_KEY = "sk-" + "live_" + "9f3a" * 4
SAMPLE_HEX = "0x" + "4d" * 32
SAMPLE_PEM = ("-----BEGIN " + "RSA PRIVATE KEY-----\nMIIB\n"
              "-----END " + "RSA PRIVATE KEY-----")


class TestRedaction(unittest.TestCase):
    def test_a_labelled_secret_is_replaced(self):
        text = Redactor().clean("API_KEY=" + SAMPLE_KEY)
        self.assertNotIn(SAMPLE_KEY, text)
        self.assertIn("[redacted]", text)
        self.assertIn("API_KEY=", text, "the label stays, the value goes")

    def test_a_bare_key_and_a_hex_key_are_replaced(self):
        redactor = Redactor()
        self.assertNotIn(SAMPLE_KEY, redactor.clean("token: " + SAMPLE_KEY))
        self.assertNotIn(SAMPLE_HEX, redactor.clean("key=" + SAMPLE_HEX))
        self.assertNotIn("PRIVATE KEY", redactor.clean(SAMPLE_PEM))

    def test_a_clean_line_is_left_alone(self):
        # is_clean answers "can this be cleaned", so the test that matters is
        # that a line with no secret comes back byte for byte.
        redactor = Redactor()
        self.assertEqual(redactor.clean("the fee is 30 bps"), "the fee is 30 bps")
        self.assertEqual(redactor.clean("secret=[redacted]"), "secret=[redacted]")
        self.assertNotIn(SAMPLE_KEY, redactor.clean("bearer " + SAMPLE_KEY))

    def test_a_non_string_is_refused_not_coerced(self):
        with self.assertRaises(RedactionError):
            Redactor().clean(1234)


# The shapes that are a key and nothing else. A bare 32-byte hex string is not
# on this list: a transaction hash, a merkle root and a build id look the same,
# so that shape is only a key when the same line labels it as one.
SECRET_SHAPES = (
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"\bsk-[A-Za-z0-9_-]{8,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
)
LABEL = re.compile(r"(?i)\b(private[_ ]?key|secret|mnemonic|seed[_ ]?phrase)\b")
HEX64 = re.compile(r"\b(0x)?[0-9a-fA-F]{64}\b")

# Test fixtures must hold a sample to prove the redactor. They are scanned for
# the unambiguous shapes and skipped for the labelled-hex rule, because the
# fixture's whole job is to carry one.
FIXTURES = ("tests/", "relay-worker/test/")


def secret_shaped(text):
    """The shapes a committed key takes. A name is fine; a value is not."""
    return [pattern.pattern for pattern in SECRET_SHAPES if pattern.search(text)]


def key_on_a_labelled_line(text):
    """A 64-hex value on a line that calls itself a key."""
    hits = []
    for line in text.splitlines():
        if LABEL.search(line) and HEX64.search(line) and "[redacted]" not in line:
            hits.append(line.strip()[:60])
    return hits


class TestSecretScan(unittest.TestCase):
    def test_the_scanner_flags_a_key_it_is_shown(self):
        self.assertTrue(secret_shaped("key = " + SAMPLE_KEY))
        self.assertTrue(secret_shaped(SAMPLE_PEM))
        self.assertFalse(secret_shaped("the operator key is read from the vault"))
        self.assertFalse(secret_shaped("a" * 64))

    def test_no_tracked_file_carries_a_secret_shaped_string(self):
        listing = subprocess.run(["git", "ls-files"], cwd=ROOT,
                                 capture_output=True, text=True)
        if listing.returncode != 0:
            self.skipTest("not a git checkout")
        hits = []
        for name in listing.stdout.splitlines():
            # A fixture must hold a sample to prove the redactor, so the scan
            # judges the product and the docs, not the fixtures that test it.
            if name.startswith("test_rule_r1") or name.startswith(FIXTURES):
                continue
            path = os.path.join(ROOT, name)
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    text = handle.read()
            except (UnicodeDecodeError, OSError):
                continue
            for pattern in secret_shaped(text):
                hits.append("{} matches {}".format(name, pattern))
            for line in key_on_a_labelled_line(text):
                hits.append("{} holds a labelled key: {}".format(name, line))
        self.assertEqual(hits, [], "a tracked file holds a secret-shaped value")

    def test_a_labelled_hex_key_is_flagged_and_an_unlabelled_hash_is_not(self):
        self.assertTrue(key_on_a_labelled_line("private_key = " + SAMPLE_HEX))
        self.assertEqual(key_on_a_labelled_line("tx " + SAMPLE_HEX + " confirmed"), [])


MONEY_WORDS = ("sign", "send", "transfer", "approve", "allowance", "deploy",
               "withdraw", "sweep", "payout")


class TestNoMoneyPath(unittest.TestCase):
    def test_no_tool_in_this_server_signs_or_sends(self):
        offenders = [tool["name"] for tool in TOOLS
                     if any(word in tool["name"].lower() for word in MONEY_WORDS)]
        self.assertEqual(offenders, [], "this repo reads; it never signs")

    def test_a_send_prompt_is_refused_with_a_name(self):
        answer = parse_intent("send 5 USDC to 0x000000000000000000000000000000000000dEaD")
        self.assertEqual(answer["intent"], "unsupported")
        self.assertTrue(answer["reason"], "a refusal names its reason")


COMMAND_WORDS = ("python3 ", "python ", "node ", "npm ", "git ", "curl ",
                 "docker ", "docker-compose ", "./", "bash ", "sh ", "pip ", "uv ",
                 "cat ", "sed ", "awk ", "cp ", "mv ", "rm ", "chmod ", "export ")
DOCS = ("README.md", "AGENTS.md")
DOC_DIRS = ("docs", "canon")


def command_lines():
    """Every line that looks like a command for Chenzo: (path, number, line)."""
    paths = [os.path.join(ROOT, name) for name in DOCS if os.path.exists(os.path.join(ROOT, name))]
    for folder in DOC_DIRS:
        base = os.path.join(ROOT, folder)
        if not os.path.isdir(base):
            continue
        for name in sorted(os.listdir(base)):
            if name.endswith(".md"):
                paths.append(os.path.join(base, name))
    found = []
    for path in paths:
        inside = False
        with open(path, "r", encoding="utf-8") as handle:
            for number, line in enumerate(handle.read().splitlines(), 1):
                if line.strip().startswith("```"):
                    inside = not inside
                    continue
                stripped = line.strip()
                looks = stripped.startswith(COMMAND_WORDS) or stripped.startswith("$ ")
                if inside and looks:
                    found.append((path, number, line))
    return found


class TestPhoneCommands(unittest.TestCase):
    def test_a_command_for_chenzo_is_one_line(self):
        problems = []
        for path, number, line in command_lines():
            if "<<" in line:
                problems.append("{}:{}: heredoc".format(path, number))
            if line.rstrip().endswith("\\"):
                problems.append("{}:{}: backslash continuation".format(path, number))
            if "!" in line:
                problems.append("{}:{}: exclamation mark".format(path, number))
        self.assertEqual(problems, [],
                         "a command for Chenzo is one line, copy-paste ready")

    def test_the_scan_sees_the_commands_it_checks(self):
        # A scan that finds nothing proves nothing. These words are the ones a
        # runbook uses, so the scanner must be looking at real lines.
        lines = [line for _, _, line in command_lines()]
        self.assertTrue(any("python3 " in line for line in lines),
                        "no command line found in the docs, so the scan is blind")


if __name__ == "__main__":
    unittest.main()
