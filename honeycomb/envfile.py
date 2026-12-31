# PURPOSE: Read an env file into os.environ, and write a safe template when absent.
"""Read an env file into os.environ, and write a safe template when absent.

The dRPC tokens are read from the environment by `honeycomb.drpc`. This module
puts them there from a file, so the server can be started without exporting
anything by hand:

    DRPC_STATISTICS_TOKEN=...
    DRPC_KEYS_TOKEN=...
    DRPC_NODECORE_TOKEN=...
    DRPC_NODECORE_OWNER_ID=...

Search order (the first file that exists is used):

    1. $HONEYCOMB_ENV_FILE            explicit, wins everything
    2. <repo>/.env
    3. ~/.config/honeycomb/honeycomb.env   what install.sh writes, and what
                                           systemd/honeycomb.service reads

Rules, chosen so a token can never leak:

  * a variable already in the environment is kept, not overwritten (so a
    systemd `Environment=` line or an interactive `export` still wins);
  * values are never printed, logged or returned — only key names;
  * `#` starts a comment only at the start of a line, so a token that contains
    `#` is safe;
  * an empty value is reported as empty and is not set;
  * the file should be 0600; a wider mode is reported as a warning.

Standard library only.
"""

from __future__ import annotations

import os
import re
import stat
import sys
from typing import Any, Dict, List, Optional, Tuple

ENV_FILE_VAR = "HONEYCOMB_ENV_FILE"
KEY_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
MAX_PRINTED_KEYS = 12

TEMPLATE = """\
# Honeycomb Cloud MCP Server — environment file.
# Read at startup. chmod 600 this file. Never commit it.
#
# dRPC dashboard -> Settings -> API Tokens. Paste each value after the "=".
DRPC_STATISTICS_TOKEN=
DRPC_KEYS_TOKEN=
DRPC_NODECORE_TOKEN=
DRPC_NODECORE_OWNER_ID=

# Optional server overrides (uncomment to use).
# HONEYCOMB_VAULT=/home/you/honeycomb_mcp_server/vault_store.db
# HONEYCOMB_RATE_LIMIT=120
# HONEYCOMB_RATE_WINDOW=60
"""


class EnvFileError(ValueError):
    """An env file could not be read."""


def home_dir() -> str:
    return os.path.expanduser("~") or "."


def default_paths(root: Optional[str] = None) -> List[str]:
    """Where the server looks when no path is given, most specific first."""
    base = os.path.abspath(root or os.getcwd())
    return [
        os.path.join(base, ".env"),
        os.path.join(home_dir(), ".config", "honeycomb", "honeycomb.env"),
    ]


def _unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
        inner = value[1:-1]
        if value[0] == '"':
            inner = inner.replace("\\n", "\n").replace('\\"', '"')
        return inner
    return value


def parse_env_text(text: str) -> Tuple[Dict[str, str], List[str]]:
    """Parse KEY=value lines. Returns (values, errors). No values in errors."""
    values: Dict[str, str] = {}
    errors: List[str] = []
    for number, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.lower().startswith("export "):
            line = line[7:].lstrip()
        if "=" not in line:
            errors.append("line {}: no '=' — skipped".format(number))
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if not KEY_PATTERN.match(key):
            errors.append("line {}: '{}' is not a valid variable name — skipped"
                          .format(number, key[:40]))
            continue
        values[key] = _unquote(value)
    return values, errors


def _mode_text(path: str) -> Tuple[Optional[str], List[str]]:
    try:
        mode = stat.S_IMODE(os.stat(path).st_mode)
    except OSError:
        return None, []
    text = "{:04o}".format(mode)
    warnings: List[str] = []
    if mode & 0o077:
        warnings.append(
            "{} is mode {}: other users can read it. Run: chmod 600 {}".format(
                path, text, path))
    return text, warnings


def _report(candidates: List[str]) -> Dict[str, Any]:
    return {
        "loaded": None,
        "path": None,
        "candidates": candidates,
        "keys_set": [],
        "keys_kept": [],
        "keys_empty": [],
        "mode": None,
        "warnings": [],
        "errors": [],
        "note": "values are never returned; only variable names",
    }


def load_env_file(
    path: Optional[str] = None,
    root: Optional[str] = None,
    environ: Optional[Dict[str, str]] = None,
    override: bool = False,
) -> Dict[str, Any]:
    """Load one env file into `environ` (default os.environ).

    With `path` set, only that file is considered. Without it, the first file in
    `default_paths(root)` that exists is used. Returns a report of names only.
    """
    env = os.environ if environ is None else environ
    explicit = ((path or "").strip()
                or (env.get(ENV_FILE_VAR) or "").strip()
                or (os.environ.get(ENV_FILE_VAR) or "").strip()
                or None)
    candidates = [os.path.expanduser(explicit)] if explicit else default_paths(root)
    report = _report(candidates)

    if explicit:
        chosen = candidates[0]
        if not os.path.isfile(chosen):
            report["errors"].append("{} does not exist — nothing was read".format(chosen))
            return report
    else:
        chosen = ""
        for candidate in candidates:
            if os.path.isfile(candidate):
                chosen = candidate
                break
        if not chosen:
            return report

    try:
        with open(chosen, "r", encoding="utf-8", errors="replace") as handle:
            text = handle.read()
    except OSError as exc:
        report["errors"].append("{} could not be read: {}".format(chosen, exc))
        return report

    values, errors = parse_env_text(text)
    report["loaded"] = True
    report["path"] = chosen
    report["errors"].extend(errors)

    mode_text, warnings = _mode_text(chosen)
    report["mode"] = mode_text
    report["warnings"].extend(warnings)

    for key, value in values.items():
        if not value.strip():
            report["keys_empty"].append(key)
            continue
        if key in env and (env.get(key) or "").strip() and not override:
            report["keys_kept"].append(key)
            continue
        env[key] = value
        report["keys_set"].append(key)

    return report


def ensure_env_file(path: Optional[str] = None) -> Dict[str, Any]:
    """Create the env file (0600) from the template when it is missing.

    An existing file is never changed, so a token already pasted stays.
    """
    target = os.path.abspath(os.path.expanduser(
        path or os.environ.get(ENV_FILE_VAR)
        or os.path.join(home_dir(), ".config", "honeycomb", "honeycomb.env")))
    parent = os.path.dirname(target)
    created = False
    try:
        if parent:
            os.makedirs(parent, mode=0o700, exist_ok=True)
        if not os.path.exists(target):
            descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
                handle.write(TEMPLATE)
            created = True
        if not created:
            try:
                os.chmod(target, 0o600)
            except OSError:
                # strict: a filesystem that refuses chmod cannot make the file more readable here
                pass
    except OSError as exc:
        raise EnvFileError("cannot create {}: {}".format(target, exc)) from None
    mode_text, warnings = _mode_text(target)
    return {
        "path": target,
        "created": created,
        "mode": mode_text,
        "warnings": warnings,
        "next": "paste the four dRPC values into {}, then restart".format(target),
        "note": "the template holds empty values only; no secret is written here",
    }


def describe(report: Optional[Dict[str, Any]]) -> str:
    """One short banner line. Never contains a value."""
    if not report or not report.get("path"):
        tried = ", ".join(report.get("candidates") or []) if report else ""
        return "none found{}".format(" (tried {})".format(tried) if tried else "")
    names = list(report.get("keys_set") or []) + list(report.get("keys_kept") or [])
    shown = ", ".join(names[:MAX_PRINTED_KEYS]) or "no variables"
    if len(names) > MAX_PRINTED_KEYS:
        shown += ", +{} more".format(len(names) - MAX_PRINTED_KEYS)
    return "{} ({})".format(report["path"], shown)


def main(argv: Optional[List[str]] = None) -> int:
    """`python3 -m honeycomb.envfile [--path F] [--create]` — names only."""
    import argparse

    parser = argparse.ArgumentParser(
        prog="python3 -m honeycomb.envfile",
        description="Inspect or create the Honeycomb env file. Never prints values.")
    parser.add_argument("--path", default=None, help="env file to use")
    parser.add_argument("--create", action="store_true",
                        help="create the file from the template when missing")
    args = parser.parse_args(argv)

    if args.create:
        result = ensure_env_file(args.path)
        print(result["path"], "created" if result["created"] else "already existed")
        for warning in result["warnings"]:
            print("warning:", warning)
        return 0

    report = load_env_file(args.path)
    print("env file:", report["path"] or "not found")
    for label in ("keys_set", "keys_kept", "keys_empty"):
        if report[label]:
            print("{}: {}".format(label, ", ".join(report[label])))
    for warning in report["warnings"]:
        sys.stderr.write("warning: {}\n".format(warning))
    for error in report["errors"]:
        sys.stderr.write("error: {}\n".format(error))
    return 0


if __name__ == "__main__":
    sys.exit(main())
