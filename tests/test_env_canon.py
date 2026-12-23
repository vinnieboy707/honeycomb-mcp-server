"""Hold every environment variable name read by the relay worker, the Python
server and the deploy scripts to one canonical list, and hold the docs to it.

Canon: config/env-names.txt (names only, never a value).
Docs: docs/DEPLOY.md and relay-worker/README.md must show the same names in the
same order between the env-name-canon markers.

The check fails when:
  * any scoped code reads a name that is not on the canon list;
  * a name on the canon list is no longer read by scoped code;
  * either doc is missing the marker block or shows a different list.

Scope is written at the top of config/env-names.txt and repeated in the scan
functions below. Worker bindings RELAY and AI are not environment names; they
live in relay-worker/wrangler.toml.
"""

import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CANON = os.path.join(ROOT, "config", "env-names.txt")
FAMILY = "HONEYCOMB_TOKEN_<CELL>"
FAMILY_PREFIX = "HONEYCOMB_TOKEN_"
DOCS = ("docs/DEPLOY.md", "relay-worker/README.md")
START = "<!-- env-name-canon:start -->"
END = "<!-- env-name-canon:end -->"
NAME_RE = re.compile(r"^[A-Z][A-Z0-9_]*$")
BINDINGS = {"RELAY", "AI"}
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv"}

PY_ENV_PATTERNS = (
    re.compile(r'os\.environ(?:\.get|\.setdefault|\.pop)?\s*[\[(]\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    re.compile(r'os\.getenv\s*\(\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    re.compile(r'\benv(?:\.get|\.setdefault|\.pop)?\s*[\[(]\s*["\']([A-Z][A-Z0-9_]+)["\']'),
)
PY_CONST = re.compile(r'^[ \t]*([A-Z][A-Z0-9_]*)\s*=\s*["\']([A-Z][A-Z0-9_]+)["\']', re.M)
JS_FAMILY = re.compile(r'(?:const|let|var)\s+[A-Z][A-Z0-9_]*NAMES\s*=\s*\[([^\]]*)\]', re.S)
SH_ASSIGN = re.compile(
    r"(?:^|[;\s])(?:(?:export|local|readonly)\s+)?([A-Za-z_][A-Za-z0-9_]*)="
)
SH_REF = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)[^}]*\}|\$([A-Za-z_][A-Za-z0-9_]*)")


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
        return handle.read()


def walk(folder, suffix):
    base = os.path.join(ROOT, folder)
    found = []
    for here, dirs, names in os.walk(base):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(names):
            if name.endswith(suffix):
                found.append(os.path.relpath(os.path.join(here, name), ROOT))
    return found


def python_files():
    return ["honeycomb_mcp_server.py", "pickle_rick_terminal.py"] + sorted(
        walk("honeycomb", ".py") + walk("scripts", ".py")
    )


def relay_files():
    return sorted(
        walk("relay-worker/src", ".js")
        + walk("relay-worker/scripts", ".mjs")
        + walk("scripts", ".mjs")
        + walk("relay-worker/supabase/functions", ".ts")
    )


def shell_files():
    return sorted(walk(".", ".sh"))


def load_canon():
    entries = []
    with open(CANON, encoding="utf-8") as handle:
        for raw in handle:
            text = raw.strip()
            if not text or text.startswith("#"):
                continue
            entries.append(text)
    return entries


def scan_python(rel):
    src = read(rel)
    hits = []
    for number, line in enumerate(src.splitlines(), 1):
        code = line.split("#", 1)[0]
        for pattern in PY_ENV_PATTERNS:
            for match in pattern.finditer(code):
                hits.append((match.group(1), rel, number))
        if re.search(r'["\']' + re.escape(FAMILY_PREFIX) + r'["\']\s*\+', code):
            hits.append((FAMILY, rel, number))
    for match in PY_CONST.finditer(src):
        const, value = match.group(1), match.group(2)
        if not (const.startswith("ENV_") or const.endswith("_ENV") or const.endswith("_VAR")):
            continue
        number = src[: match.start()].count("\n") + 1
        hits.append((value, rel, number))
    return hits


def strip_js_comments(src):
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    return re.sub(r"(^|[^:])//[^\n]*", r"\1", src, flags=re.M)


def scan_js(rel):
    src = strip_js_comments(read(rel))
    hits = []
    patterns = (
        re.compile(r"\benv\.([A-Z][A-Z0-9_]+)"),
        re.compile(r'\benv\[\s*["\']([A-Z][A-Z0-9_]+)["\']\s*\]'),
        re.compile(r'Deno\.env\.get\(\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    )
    for pattern in patterns:
        for match in pattern.finditer(src):
            name = match.group(1)
            if name in BINDINGS:
                continue
            hits.append((name, rel, src[: match.start()].count("\n") + 1))
    for match in JS_FAMILY.finditer(src):
        for name in re.findall(r'["\']([A-Z][A-Z0-9_]+)["\']', match.group(1)):
            hits.append((name, rel, src[: match.start()].count("\n") + 1))
    return hits


def scan_shell(rel):
    src = read(rel)
    lines = src.splitlines()
    active = [line for line in lines if not line.lstrip().startswith("#")]
    assigned = set(match.group(1) for match in SH_ASSIGN.finditer("\n".join(active)))
    hits = []
    for number, line in enumerate(lines, 1):
        if line.lstrip().startswith("#"):
            continue
        for match in SH_REF.finditer(line):
            name = match.group(1) or match.group(2)
            if name.isupper() and name not in assigned:
                hits.append((name, rel, number))
    return hits


def code_hits():
    hits = []
    for rel in python_files():
        hits.extend(scan_python(rel))
    for rel in relay_files():
        hits.extend(scan_js(rel))
    for rel in shell_files():
        hits.extend(scan_shell(rel))
    return hits


def doc_names(rel):
    src = read(rel)
    if src.count(START) != 1 or src.count(END) != 1:
        return None, "expected one %s and one %s marker" % (START, END)
    body = src.split(START, 1)[1].split(END, 1)[0]
    names = []
    fenced = False
    for raw in body.splitlines():
        line = raw.strip()
        if line.startswith("```"):
            fenced = not fenced
            continue
        if fenced and line:
            names.append(line)
    if fenced:
        return None, "unclosed code fence between the markers"
    return names, None


class TestEnvironmentNameCanon(unittest.TestCase):
    def setUp(self):
        self.canon = load_canon()
        self.hits = code_hits()

    def test_canon_file_is_clean(self):
        self.assertGreater(len(self.canon), 0, "config/env-names.txt is empty")
        self.assertEqual(len(self.canon), len(set(self.canon)), "duplicate name in config/env-names.txt")
        self.assertEqual(self.canon, sorted(self.canon), "config/env-names.txt must be sorted")
        self.assertIn(FAMILY, self.canon, "config/env-names.txt must keep the HONEYCOMB_TOKEN_<CELL> family line")
        for name in self.canon:
            if name == FAMILY:
                continue
            self.assertRegex(name, NAME_RE, "not an environment variable name: " + name)

    def test_every_name_read_by_code_is_on_canon(self):
        extra = {}
        for name, rel, line in self.hits:
            if name not in self.canon:
                extra.setdefault(name, "{}:{}".format(rel, line))
        self.assertEqual(
            extra,
            {},
            "code reads names that are not on config/env-names.txt: "
            + ", ".join(sorted(extra))
            + " ("
            + ", ".join("{} at {}".format(k, extra[k]) for k in sorted(extra))
            + ")",
        )

    def test_every_canon_name_is_read_by_code(self):
        used = set(name for name, _, _ in self.hits)
        stale = sorted(name for name in self.canon if name not in used)
        self.assertEqual(
            stale,
            [],
            "names on config/env-names.txt are no longer read by code: " + ", ".join(stale),
        )

    def test_docs_show_the_exact_canon_list(self):
        for rel in DOCS:
            names, error = doc_names(rel)
            self.assertIsNone(error, "{}: {}".format(rel, error))
            self.assertEqual(
                names,
                self.canon,
                "{} env-name-canon block disagrees with config/env-names.txt: missing {}, extra {}".format(
                    rel,
                    sorted(set(self.canon) - set(names)),
                    sorted(set(names) - set(self.canon)),
                ),
            )


if __name__ == "__main__":
    unittest.main()
