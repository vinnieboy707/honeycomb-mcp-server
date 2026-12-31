#!/usr/bin/env python3
# PURPOSE: Operator script that runs check canon for honeycomb-mcp-server.
"""Check a canon folder against R5: a claim carries its URL and its date.

Rule this file enforces (docs/skills/R5-doc-to-policy.md):

    Never invent a value. A claim without a source is removed, not softened.
    claims.md holds hard numbers with a URL and a date; a page that could not
    be fetched goes in not-fetched.md, and a source that gives no number is
    written as "gives none" rather than left blank or guessed.

Usage:
    python3 scripts/check_canon.py [canon]

Exit 0 when every claim row carries its URL and its date and every topic that
failed a fetch has a not-fetched.md. Exit 1 when one does not.

Standard library only. It reads. It writes nothing.
"""

from __future__ import annotations

import os
import re
import sys
from typing import List, Tuple

URL = re.compile(r"https?://\S+")
DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
FAILED = re.compile(r"(?i)\b(fetch failed|failed:|could not be fetched|not fetched)\b")
EMPTY_VALUES = ("", "-", "—", "n/a", "none", "null")


def _cells(line: str) -> List[str]:
    return [part.strip() for part in line.strip().strip("|").split("|")]


def claim_problems(text: str) -> List[Tuple[int, str]]:
    """Every problem with the claim table in `text`, as (line number, message)."""
    problems: List[Tuple[int, str]] = []
    for number, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        if set(stripped) <= set("|-: "):
            continue  # the separator row
        cells = _cells(stripped)
        if cells and cells[0].lower() in ("number", "value", "claim", "fact"):
            continue  # the header row
        if not any(URL.search(cell) for cell in cells):
            problems.append((number, "claim row has no URL"))
        if not any(DATE.search(cell) for cell in cells):
            problems.append((number, "claim row has no date"))
        if cells and cells[0].lower() in EMPTY_VALUES and "gives none" not in stripped.lower():
            problems.append((number, 'a missing value must read "gives none"'))
    return problems


def topic_problems(folder: str) -> List[Tuple[str, str]]:
    """Every problem with one topic folder, as (path, message)."""
    problems: List[Tuple[str, str]] = []
    names = sorted(os.listdir(folder))
    failed = False
    for name in names:
        if not name.endswith(".md"):
            continue
        path = os.path.join(folder, name)
        with open(path, "r", encoding="utf-8") as handle:
            text = handle.read()
        if FAILED.search(text):
            failed = True
        if name == "claims.md":
            for number, message in claim_problems(text):
                problems.append((os.path.join(path) + ":" + str(number), message))
    if failed and "not-fetched.md" not in names:
        problems.append((folder, "a fetch failed, so not-fetched.md is required"))
    return problems


def check(root: str) -> List[Tuple[str, str]]:
    """Every problem under `root`. A folder with no claims.md has no claims."""
    problems: List[Tuple[str, str]] = []
    for name in sorted(os.listdir(root)):
        folder = os.path.join(root, name)
        if os.path.isdir(folder):
            problems.extend(topic_problems(folder))
    return problems


def main(argv: List[str]) -> int:
    root = argv[1] if len(argv) > 1 else "canon"
    if not os.path.isdir(root):
        print("check_canon: no canon folder at " + root, file=sys.stderr)
        return 1
    problems = check(root)
    for path, message in problems:
        print(path + ": " + message, file=sys.stderr)
    if problems:
        print("check_canon: " + str(len(problems)) + " problem(s)", file=sys.stderr)
        return 1
    print("check_canon: ok — every claim row carries a URL and a date")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
