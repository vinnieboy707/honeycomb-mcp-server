# PURPOSE: Test file that checks test env canon for honeycomb-mcp-server.
"""Hold every environment variable name read anywhere in this repository to one
canonical list, and hold the docs to it.

Canon: config/env-names.txt (names only, never a value).
Docs: docs/DEPLOY.md and relay-worker/README.md must show the same names in the
same order between the env-name-canon markers.

The check fails when:
  * any file in the repo reads a name that is not on the canon list, including
    .env.example and GitHub workflow files;
  * a name on the canon list is no longer read anywhere in the repo;
  * either doc is missing the marker block or shows a different list.

Scope is written at the top of config/env-names.txt and repeated in the scan
functions below. Worker bindings RELAY and AI are not environment names; they
live in relay-worker/wrangler.toml.
"""

import json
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
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".wrangler", ".venv", "dist", "build"}
HISTORY_FAKE = {"RELAY_TOKN"}
HISTORY_FILES = {"CHANGELOG.md", "OPEN-WORK.json"}
HISTORY_PREFIX = ("handoff/log/",)
FIXTURE_FAKE = {"LAZY_INPUT"}
TEST_PREFIX = ("tests/", "relay-worker/test/", ".agents/test/")
REQUIRED_SOURCES = (
    ".agents/handoff.mjs",
    ".agents/test/handoff.test.mjs",
    ".claude/settings.json",
    ".github/workflows/verify.yml",
    "CHANGELOG.md",
    "Dockerfile",
    "config/env-names.txt",
    "config/honeycomb_mcp_manifest.json",
    "docker-compose.yml",
    "docs/DEPLOY.md",
    "handoff/README.md",
    "handoff/baseline.json",
    "relay-worker/README.md",
    "relay-worker/scripts/prove-all-routes.sh",
    "relay-worker/scripts/deploy-and-prove.sh",
    "relay-worker/test/deploy-secret-preflight-guard.test.mjs",
    "relay-worker/test/helpers/error-log.mjs",
    "relay-worker/wrangler.toml",
    "supabase/sql/secrets_seed.sql",
    "systemd/honeycomb.service",
    "tests/test_env_canon.py",
)

PY_ENV_PATTERNS = (
    re.compile(r'os\.environ(?:\.get|\.setdefault|\.pop)?\s*[\[(]\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    re.compile(r'os\.getenv\s*\(\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    re.compile(r'\benv(?:\.get|\.setdefault|\.pop)?\s*[\[(]\s*["\']([A-Z][A-Z0-9_]+)["\']'),
    re.compile(r'del\s+os\.environ\[\s*["\']([A-Z][A-Z0-9_]+)["\']\s*\]'),
)
PY_CONST = re.compile(r'^[ \t]*([A-Z][A-Z0-9_]*)\s*=\s*["\']([A-Z][A-Z0-9_]+)["\']', re.M)
PY_ENV_TUPLE = re.compile(r'^\s*[A-Z][A-Z0-9_]*_ENV\s*=\s*\(([^)]*)\)', re.M | re.S)
PY_ENV_DICT = re.compile(r'(?:patch\.dict\(\s*os\.environ\s*,\s*|environment\s*=\s*)\{([^}]*)\}', re.S)
JS_ENV_DOT = re.compile(r'\benv\.([A-Z][A-Z0-9_]+)')
JS_ENV_IDX = re.compile(r'\benv\[\s*["\']([A-Z][A-Z0-9_]+)["\']\s*\]')
JS_PROTO = re.compile(r'process\.env\.([A-Z][A-Z0-9_]+)')
JS_PROTO_IDX = re.compile(r'process\.env\[\s*["\']([A-Z][A-Z0-9_]+)["\']\s*\]')
JS_DENO = re.compile(r'Deno\.env\.get\(\s*["\']([A-Z][A-Z0-9_]+)["\']')
JS_DELETE = re.compile(r'\bdelete\s+[A-Za-z_$][\w$]*\.([A-Z][A-Z0-9_]+)')
JS_NAMES = re.compile(r'(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[([^\]]*)\]', re.S)
JS_ENV_OBJ = re.compile(r'(?:\benv\s*:\s*|\b(?:const|let|var)\s+env\s*=\s*)\{([^}]*)\}', re.S)
SH_ASSIGN = re.compile(r"(?:^|[;\s])(?:(?:export|local|readonly)\s+)?([A-Za-z_][A-Za-z0-9_]*)=")
SH_REF = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)[^}]*\}|\$([A-Za-z_][A-Za-z0-9_]*)")
SH_EXPORT = re.compile(r"^\s*export\s+((?:[A-Z][A-Z0-9_]+\s*)+)")
DOC_ASSIGN = re.compile(r'(?:^|[\s`\'"(])(?:export\s+)?([A-Z][A-Z0-9_]{2,})=')
WORKSPACE_ENV = re.compile(r"\benv\s+([A-Z][A-Z0-9]*_[A-Z0-9_]+(?:,[A-Z][A-Z0-9]*_[A-Z0-9_]+)*)\b")
DOC_ENV_CONTEXT = re.compile(
    r"\b(alias|aliases|keeper env|env var|environment variable|secret name|env name)\b", re.I
)
SECRET_REF = re.compile(r"\$\{\{\s*(?:secrets|vars)\.([A-Z][A-Z0-9_]+)\s*\}\}")
WRANGLER_SECRET = re.compile(r"wrangler\s+(?:@\d+\s+)?secret\s+put\s+([A-Z][A-Z0-9_]+)")
SQL_ENV_ROW = re.compile(r"\('([A-Z][A-Z0-9_]+)',\s*'[^']*',\s*'[^']*',\s*'env'")
JSON_DOLLAR = re.compile(r"\$([A-Z][A-Z0-9_]+)")


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
        return handle.read()


def load_canon():
    entries = []
    with open(CANON, encoding="utf-8") as handle:
        for raw in handle:
            text = raw.strip()
            if not text or text.startswith("#"):
                continue
            entries.append(text)
    return entries


def is_history(rel):
    return rel in HISTORY_FILES or any(rel.startswith(prefix) for prefix in HISTORY_PREFIX)


def is_test_path(rel):
    return any(rel.startswith(prefix) for prefix in TEST_PREFIX)


def walk_repo():
    files = []
    for base, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(names):
            rel = os.path.relpath(os.path.join(base, name), ROOT).replace(os.sep, "/")
            files.append(rel)
    return files


def text_of(rel):
    try:
        with open(os.path.join(ROOT, rel), "rb") as handle:
            raw = handle.read()
    except OSError:
        return None, "unreadable"
    if b"\x00" in raw:
        return None, "binary (NUL byte)"
    try:
        return raw.decode("utf-8"), None
    except UnicodeDecodeError:
        return None, "binary (not UTF-8)"


def py_code(text):
    return "\n".join(line.split("#", 1)[0] for line in text.splitlines())


def js_code(text):
    return re.sub(r"(^|[^:])//[^\n]*", r"\1", text, flags=re.M)


def line_at(text, needle, start=0):
    pos = text.find(needle, start)
    return 1 if pos < 0 else text[:pos].count("\n") + 1


def scan_file(rel, text):
    hits = []

    def add(name, line):
        if not name or name in BINDINGS:
            return
        if name in HISTORY_FAKE and is_history(rel):
            return
        if name in FIXTURE_FAKE and is_test_path(rel):
            return
        hits.append((name, rel, max(1, line)))

    ext = os.path.splitext(rel)[1].lower()
    base = os.path.basename(rel)
    code = py_code(text) if ext == ".py" else js_code(text) if ext in (".js", ".mjs", ".cjs", ".ts", ".tsx") else text

    patterns = (JS_ENV_DOT, JS_ENV_IDX, JS_PROTO, JS_PROTO_IDX, JS_DENO) + PY_ENV_PATTERNS
    for pattern in patterns:
        for match in pattern.finditer(code):
            add(match.group(1), code[: match.start()].count("\n") + 1)
    for match in JS_DELETE.finditer(code):
        add(match.group(1), code[: match.start()].count("\n") + 1)

    if ext == ".py":
        for match in PY_CONST.finditer(py_code(text)):
            const, value = match.group(1), match.group(2)
            if const.startswith("ENV_") or const.endswith("_ENV") or const.endswith("_VAR"):
                add(value, code[: match.start()].count("\n") + 1)
        for match in PY_ENV_TUPLE.finditer(code):
            for value in re.findall(r'["\']([A-Z][A-Z0-9_]+)["\']', match.group(1)):
                add(value, code[: match.start()].count("\n") + 1)
        for match in PY_ENV_DICT.finditer(code):
            for key in re.findall(r'["\']([A-Z][A-Z0-9_]+)["\']\s*:', match.group(1)):
                add(key, code[: match.start()].count("\n") + 1)
        for match in re.finditer(r'["\']' + re.escape(FAMILY_PREFIX) + r'["\']\s*\+', code):
            add(FAMILY, code[: match.start()].count("\n") + 1)

    if ext in (".js", ".mjs", ".cjs", ".ts", ".tsx"):
        for match in JS_NAMES.finditer(code):
            var, body = match.group(1), match.group(2)
            if not re.search(r"names|env", var, re.I):
                continue
            for value in re.findall(r'["\']([A-Z][A-Z0-9_]+)["\']', body):
                add(value, code[: match.start()].count("\n") + 1)
        for match in JS_ENV_OBJ.finditer(code):
            for key in re.findall(r"([A-Z][A-Z0-9_]+)\s*:", match.group(1)):
                add(key, code[: match.start()].count("\n") + 1)

    if ext == ".sh" or rel.startswith(".githooks/"):
        lines = text.splitlines()
        active = [line for line in lines if not line.lstrip().startswith("#")]
        assigned = set(match.group(1) for match in SH_ASSIGN.finditer("\n".join(active)))
        for number, line in enumerate(lines, 1):
            if line.lstrip().startswith("#"):
                continue
            for match in SH_REF.finditer(line):
                name = match.group(1) or match.group(2)
                if name.isupper() and name not in assigned:
                    add(name, number)
            export = SH_EXPORT.match(line)
            if export:
                for name in export.group(1).split():
                    add(name, number)

    if ext == ".json":
        try:
            data = json.loads(text)
        except ValueError:
            data = None

        def walk_json(obj, path=()):
            if isinstance(obj, dict):
                for key, value in obj.items():
                    if key == "env" and isinstance(value, dict):
                        for name in value:
                            add(name, line_at(code, '"' + name + '"'))
                    if key == "requiredEnv" and isinstance(value, list):
                        for name in value:
                            if isinstance(name, str):
                                add(name, line_at(code, '"' + name + '"'))
                    walk_json(value, path + (key,))
            elif isinstance(obj, list):
                for value in obj:
                    walk_json(value, path)
            elif isinstance(obj, str):
                if path and not any(str(part).startswith("_") for part in path):
                    for match in re.finditer(r"\$\{([A-Z][A-Z0-9_]+)\}", obj):
                        add(match.group(1), line_at(code, match.group(0)))

        if data is not None:
            walk_json(data)
        for number, line in enumerate(text.splitlines(), 1):
            for match in JSON_DOLLAR.finditer(line):
                add(match.group(1), number)

    if ext in (".yml", ".yaml"):
        lines = text.splitlines()
        env_indent = None
        for number, line in enumerate(lines, 1):
            stripped = line.strip()
            if stripped.startswith("#"):
                continue
            start_env = re.match(r"^(\s*)env\s*:\s*$", line)
            if start_env:
                env_indent = len(start_env.group(1)) + 2
                continue
            if env_indent is not None:
                indent = len(line) - len(line.lstrip(" "))
                if stripped and indent < env_indent - 1:
                    env_indent = None
                else:
                    key = re.match(r"^\s*([A-Z][A-Z0-9_]+)\s*:", line)
                    if key:
                        add(key.group(1), number)
                    item = re.match(r"^\s*-\s*([A-Z][A-Z0-9_]+)\s*=", line)
                    if item:
                        add(item.group(1), number)
            for match in SECRET_REF.finditer(line):
                add(match.group(1), number)

    if base == "Dockerfile" or ext == ".service":
        for number, line in enumerate(text.splitlines(), 1):
            stripped = line.strip()
            if stripped.startswith("#"):
                continue
            if base == "Dockerfile":
                for match in re.finditer(r"(?:^|\s)([A-Z][A-Z0-9_]+)=", line):
                    add(match.group(1), number)
            else:
                match = re.match(r'Environment=(?:"?)([A-Z][A-Z0-9_]+)=', stripped)
                if match:
                    add(match.group(1), number)

    if base == "wrangler.toml":
        in_vars = False
        for number, line in enumerate(text.splitlines(), 1):
            match = WRANGLER_SECRET.search(line)
            if match:
                add(match.group(1), number)
            stripped = line.strip()
            if stripped.startswith("["):
                in_vars = "vars" in stripped
                continue
            if in_vars:
                key = re.match(r"^([A-Z][A-Z0-9_]+)\s*=", stripped)
                if key:
                    add(key.group(1), number)

    if ext == ".sql":
        for match in SQL_ENV_ROW.finditer(text):
            add(match.group(1), text[: match.start()].count("\n") + 1)

    if ext in (".md", ".txt"):
        for number, line in enumerate(text.splitlines(), 1):
            for match in DOC_ASSIGN.finditer(line):
                add(match.group(1), number)
            for match in WORKSPACE_ENV.finditer(line):
                for name in match.group(1).split(","):
                    add(name, number)
            if DOC_ENV_CONTEXT.search(line):
                for match in re.finditer(r"`([A-Z][A-Z0-9_]{2,})`", line):
                    add(match.group(1), number)

    if base.startswith(".env"):
        for number, line in enumerate(text.splitlines(), 1):
            match = re.match(r"^\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=", line)
            if match:
                add(match.group(1), number)

    return hits


def repo_scan():
    scanned = set()
    skipped = []
    hits = []
    for rel in walk_repo():
        text, reason = text_of(rel)
        if text is None:
            skipped.append((rel, reason))
            continue
        scanned.add(rel)
        hits.extend(scan_file(rel, text))
    return scanned, skipped, hits


def doc_names(rel):
    src = read(rel)
    if src.count(START) != 1 or src.count(END) != 1:
        return None, "expected one %s and one %s marker" % (START, END)
    between = src.split(START, 1)[1].split(END, 1)[0]
    lines = [line.strip() for line in between.splitlines()]
    fence_open = [line for line in lines if line.startswith("```")]
    if fence_open != ["```", "```"]:
        return None, "expected one fenced block inside the markers"
    inside = lines[lines.index("```") + 1 : lines.index("```", lines.index("```") + 1)]
    entries = [line for line in inside if line]
    return entries, None


class EnvCanonTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.canon = load_canon()
        cls.scanned, cls.skipped, cls.hits = repo_scan()

    def test_canon_is_sorted_unique_names_only(self):
        self.assertTrue(self.canon, "config/env-names.txt is empty")
        self.assertEqual(len(self.canon), len(set(self.canon)), "duplicate names in config/env-names.txt")
        self.assertEqual(self.canon, sorted(self.canon), "config/env-names.txt is not sorted")
        for name in self.canon:
            if name == FAMILY:
                continue
            self.assertRegex(name, NAME_RE, "bad env name in config/env-names.txt: " + name)

    def test_every_repo_env_name_is_on_canon(self):
        canon = set(self.canon)
        extra = {}
        for name, rel, line in self.hits:
            if name not in canon:
                extra.setdefault(name, "{}:{}".format(rel, line))
        self.assertEqual(
            extra,
            {},
            "env names read in the repo but missing from config/env-names.txt: "
            + ", ".join("{} ({})".format(key, extra[key]) for key in sorted(extra)),
        )

    def test_every_canon_name_is_read_in_repo(self):
        used = set(name for name, _, _ in self.hits)
        stale = sorted(name for name in self.canon if name not in used)
        self.assertEqual(
            stale,
            [],
            "names on config/env-names.txt are no longer read in the repo: " + ", ".join(stale),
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

    def test_scan_covers_repo_files_and_records_skip_reasons(self):
        for rel in REQUIRED_SOURCES:
            self.assertIn(rel, self.scanned, "required env source was not scanned: " + rel)
        for rel, reason in self.skipped:
            self.assertTrue(reason, "skipped file has no reason: " + rel)
        self.assertEqual(self.scanned | set(rel for rel, _ in self.skipped), set(walk_repo()))

    def test_scanner_reads_env_example_and_workflow_files(self):
        hits = scan_file(
            ".env.example",
            "# comment\nexport NEW_ENV_EXAMPLE_NAME=value\nOTHER_ENV_EXAMPLE_NAME=value\n",
        )
        names = {name for name, _, _ in hits}
        self.assertEqual(names, {"NEW_ENV_EXAMPLE_NAME", "OTHER_ENV_EXAMPLE_NAME"})
        workflow = (
            "name: test\n"
            "on: [push]\n"
            "env:\n"
            "  WORKFLOW_ONLY_NAME: value\n"
            "jobs:\n"
            "  test:\n"
            "    steps:\n"
            "      - run: echo ${{ secrets.WORKFLOW_SECRET_NAME }} ${{ vars.WORKFLOW_VAR_NAME }}\n"
        )
        hits = scan_file(".github/workflows/test.yml", workflow)
        names = {name for name, _, _ in hits}
        self.assertEqual(names, {"WORKFLOW_ONLY_NAME", "WORKFLOW_SECRET_NAME", "WORKFLOW_VAR_NAME"})

    def test_scanner_reads_wrangler_sql_docker_and_systemd_shapes(self):
        wrangler = '[vars]\nWRANGLER_VAR_ONLY = "1"\n# npx wrangler secret put WRANGLER_SECRET_ONLY\n'
        self.assertEqual({name for name, _, _ in scan_file("wrangler.toml", wrangler)}, {"WRANGLER_VAR_ONLY", "WRANGLER_SECRET_ONLY"})
        sql = "insert into cell_secrets values ('SQL_ENV_ONLY', 'g', 'c', 'env', 'x', 'ok', 'note');\n"
        self.assertEqual({name for name, _, _ in scan_file("supabase/sql/seed.sql", sql)}, {"SQL_ENV_ONLY"})
        docker = "FROM python:3.12-slim\nENV DOCKER_ENV_ONLY=1 \\\n    PYTHONUNBUFFERED=1\n"
        self.assertEqual({name for name, _, _ in scan_file("Dockerfile", docker)}, {"DOCKER_ENV_ONLY", "PYTHONUNBUFFERED"})
        service = "[Service]\nEnvironment=SYSTEMD_ENV_ONLY=1\n"
        self.assertEqual({name for name, _, _ in scan_file("systemd/test.service", service)}, {"SYSTEMD_ENV_ONLY"})


if __name__ == "__main__":
    unittest.main()
