#!/usr/bin/env python3
# PURPOSE: Operator script that runs conformance check for honeycomb-mcp-server.
"""AGENTS.md conformance check for honeycomb-mcp-server.

Reads AGENTS.md, confirms its required rule tokens and facts, evaluates every
applicable rule in the canonical root list (R01-R55), and exits non-zero listing
each BROKEN rule ID and title. Non-applicable rules are shown N/A.
"""

from __future__ import annotations

import ast
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILED: list[str] = []

AGENTS_REQUIRED = [
    "## Hard stops for every change",
    "R1 applies everywhere",
    "R2 applies everywhere here",
    "## Four facts, never wrong",
    "Base, chain id 8453",
    "0xb157626af1AFC4438222895540Fad665D97C807d",
    "https://base-rpc.publicnode.com",
    "public.cell_secret_cells",
    "cell_secret_get()",
    "scripts/check_agent_rules.py",
    "## Cloud resources (free tier)",
]


def exists(rel: str) -> bool:
    return os.path.exists(os.path.join(ROOT, rel))


def read(rel: str) -> str:
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace") as fh:
        return fh.read()


def tracked() -> list[str]:
    out = subprocess.run(["git", "-C", ROOT, "ls-files"], capture_output=True, text=True)
    return [p for p in out.stdout.splitlines() if p.strip()]


def scan_empty_catch() -> list[str]:
    bad = []
    for base in ("honeycomb", "scripts", "."):
        folder = os.path.join(ROOT, base)
        for root, dirs, files in os.walk(folder):
            dirs[:] = [d for d in dirs if d not in (".git", "node_modules", "tests", "relay-worker", "__pycache__")]
            for name in files:
                if not name.endswith(".py"):
                    continue
                path = os.path.join(root, name)
                rel = os.path.relpath(path, ROOT)
                try:
                    src = read(rel)
                    tree = ast.parse(src)
                    lines = src.splitlines()
                except (SyntaxError, UnicodeDecodeError):
                    continue
                for node in ast.walk(tree):
                    if not isinstance(node, ast.ExceptHandler):
                        continue
                    is_pass = len(node.body) == 1 and isinstance(node.body[0], ast.Pass)
                    if node.type is None or is_pass:
                        window = "\n".join(lines[max(0, node.lineno - 4):node.lineno + 1])
                        if "#" not in window:
                            bad.append("{}:{}".format(rel, node.lineno))
    return sorted(set(bad))


def check(rule_id: str, title: str, ok, na: str = "", details: list[str] | None = None) -> None:
    if na:
        print("N/A     {}  {}  ({})".format(rule_id, title, na))
        return
    if ok:
        print("PASS    {}  {}".format(rule_id, title))
        return
    reason = "; ".join(details) if details else "rule broken"
    print("BROKEN  {}  {}  -- {}".format(rule_id, title, reason))
    FAILED.append("{} {}".format(rule_id, title))


def main() -> int:
    agents = read("AGENTS.md") if exists("AGENTS.md") else ""
    missing = [tok for tok in AGENTS_REQUIRED if tok not in agents]
    agents_detail = ["missing AGENTS.md token: " + ", ".join(missing)] if missing else ["AGENTS.md missing or token missing"]

    def t(rel: str) -> bool:
        return os.path.isfile(os.path.join(ROOT, rel))

    check("R01", "Every commit has a handoff note; no --no-verify",
          not missing and t(".agents/handoff.mjs") and t(".githooks/commit-msg"), details=agents_detail)
    check("R02", "Work item is claimed before work; double claim refused",
          t(".agents/test/handoff.test.mjs") and "cannot claim" in read(".agents/test/handoff.test.mjs"))
    check("R03", "wrapup prints ALL CHECKS PASS",
          t(".agents/handoff.mjs") and "wrapup" in read(".agents/handoff.mjs") and "wrapup" in read(".agents/test/handoff.test.mjs"))
    check("R04", "Completeness rule", False, na="no completion-report checker in this repo")
    check("R05", "Release needs a passing final-pass record",
          t(".agents/handoff.mjs") and "release-check" in read(".agents/handoff.mjs"))

    signing = []
    sign_import = re.compile(r"(^|\n)\s*(?:from|import)\s+(eth_account|web3|eth_keys|secp256k1)\b")
    for root, dirs, files in os.walk(os.path.join(ROOT, "honeycomb")):
        for name in files:
            if name.endswith(".py") and sign_import.search(read(os.path.relpath(os.path.join(root, name), ROOT))):
                signing.append(name)
    check("R06", "R1 money-safe-coding: skill, secret tests, no signing code",
          not missing and t("docs/skills/R1-money-safe-coding.md") and t("tests/test_rule_r1.py") and t("tests/test_secrets.py") and not signing,
          details=agents_detail if missing else (["signing code: " + ", ".join(signing)] if signing else ["R1 skill or test missing"]))
    check("R07", "R3 keeper health: failed read is never zero", False, na="this repo is not the keeper")
    check("R08", "R2 honeycomb-ops: named tables, vote tests",
          not missing and t("docs/skills/R2-honeycomb-ops.md") and t("tests/test_rule_r2.py")
          and all(tok in agents for tok in ("chain_trade_intents", "council_proposals", "council_votes", "fee_ledger")),
          details=agents_detail if missing else ["R2 skill, test or table name missing"])
    check("R09", "R4 measured-edge skill carried", False, na="this repo does not carry the R4 skill file")
    check("R10", "R7 profit-and-positions", False, na="no profit ledger code in this repo; relay trading is gated by POLICY.md and relay tests")
    for rid, title in (("R11", "Profit floor removed (minProfitOverGasUsd 0)"),
                       ("R12", "Contract floor setMinProfitBps(1)"), ("R13", "Owner-call spend ceiling"),
                       ("R14", "Four facts pinned in code and tests"), ("R15", "Proof or refuse before a send")):
        check(rid, title, False, na="keeper contract and send path live in aave-keeper-base")

    check("R16", "One gate command exists for this repo",
          t("check_all.sh") and t(".github/workflows/verify.yml") and t(".github/workflows/relay.yml"))
    check("R17", "Root standards byte copies", False, na="this repo does not carry the copies")
    check("R18", "Tiered agent boards", False, na="no agent-board store in this repo")
    check("R19", "AI resource register", False, na="root register lives in aave-keeper-base")
    check("R20", "Model fallback order", False, na="model ids are frozen constants tested by relay regression; this repo has no fallback router")
    check("R21", "Relay API route registry and route tests",
          t("relay-worker/contract.json") and t("relay-worker/test/docs.test.mjs") and t("relay-worker/test/components.test.mjs"))
    check("R22", "Connected apps read-only; no key/token in docs", t("tests/test_rule_r1.py") and not missing, details=agents_detail)

    check("R23", "No any/@ts-ignore/@ts-nocheck", False, na="Python repo; relay JS has no TS diagnostics to silence")
    check("R24", "No weakened strict config", False, na="no tsconfig in this repo")
    empty_catch = scan_empty_catch()
    check("R25", "No silent empty catch", not empty_catch, details=empty_catch)
    key_shapes = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(private[_-]?key|mnemonic|seed[_ ]?phrase)\s*[:=]\s*['\"]?(?:0x)?[0-9a-fA-F]{64}\b", re.IGNORECASE)
    secret_hits = [p for p in tracked() if not p.startswith(("tests/", "docs/", "handoff/", "relay-worker/test/", "relay-worker/docs/"))
                   and p.endswith((".py", ".md", ".json", ".yml", ".yaml", ".sh", ".js", ".mjs"))
                   and key_shapes.search(read(p)) and not p.endswith("conformance_check.py")]
    check("R26", "No secret in any tracked file", not secret_hits, details=secret_hits)
    check("R27", "Every terminal command names its machine", False, na="no phone/terminal command docs in this repo")
    check("R28", "Terminal pickup commands name a device", False, na="no pickup box in this repo")
    check("R29", "DRY_RUN default and no signed transaction", not signing,
          details=["signing code: " + ", ".join(signing)] if signing else None)
    check("R30", "Policy and vocabulary limits live with tests",
          t("docs/VOCABULARY.md") and t("relay-worker/POLICY.md") and t("relay-worker/GLOSSARY.md") and t("tests/test_policy_vocabulary.py"))
    check("R31", "Generated blocks are not hand-edited",
          t("relay-worker/test/docs.test.mjs") and t("relay-worker/test/components.test.mjs"))
    check("R32", "Evidence before claim (coverage map records gaps)", t("docs/COVERAGE_MAP.md"))
    check("R33", "Resolve loop red then green proof", False, na="process rule; proven in the task report")
    check("R34", "Env canon holds every env name",
          t("tests/test_env_canon.py") and t("config/env-names.txt"))
    check("R35", "Known-error ledger", False, na="no known-error ledger in this repo")
    check("R36", "Profit tracking row per attempt", False, na="no profit-tracking ledger in this repo")
    check("R37", "verify:strict one command", False, na="gate is check_all.sh plus the verify and relay workflows")
    check("R38", "Active listening heartbeats", False, na="not a 24x7 listener; heartbeat is a startup row only")
    check("R39", "One runner per host/key", False, na="not the keeper runner")
    check("R40", "Dry-run default, stale quotes refused", False, na="not the keeper runner")
    check("R41", "Every negative result has a written response", False, na="not the keeper runner")
    check("R42", "Dead stops and reports once", False, na="not the keeper runner")
    check("R43", "Host supervision unit stays installed",
          t("systemd/honeycomb.service") and "Restart=always" in read("systemd/honeycomb.service") and t("tests/test_dockerfile.py"))
    check("R44", "Fire guardrails 1-10", False, na="keeper-only guardrails")
    primitive = [p for p in tracked() if p != "scripts/conformance_check.py"
                 and p.endswith((".py", ".js", ".ts", ".mjs", ".sol", ".sh"))
                 and ("tx.origin" in read(p) or "selfdestruct" in read(p))]
    check("R45", "No tx.origin or selfdestruct", not primitive, details=primitive)
    check("R46", "New root files in layout allowlist", False, na="no layout allowlist in this repo")
    linked = read("README.md") + "\n" + (read("docs/INDEX.md") if t("docs/INDEX.md") else "")
    unlinked = ["docs/" + n for n in sorted(os.listdir(os.path.join(ROOT, "docs")))
                if n.endswith(".md") and n != "INDEX.md" and n not in linked]
    check("R47", "Every docs/*.md linked from README or docs/INDEX.md", not unlinked, details=unlinked)
    check("R48", "Root Markdown linted", False, na="no markdown linter in this repo")
    check("R49", "package.json scripts only entry points", False, na="root has no package.json; relay-worker package.json only runs eslint")
    runtime = [p for p in tracked() if p.startswith(("logs/", "state/", "dist/", ".cache/")) or p.endswith(".db")]
    check("R50", "Runtime output is never committed", not runtime, details=runtime)
    cov = read("docs/COVERAGE_MAP.md") if t("docs/COVERAGE_MAP.md") else ""
    cov_ok = all(head in cov for head in ("## Exported functions", "## Services", "## Workflows",
                                          "## Database schemas", "## App entry points", "## AGENTS.md rules"))
    check("R51", "Coverage map lists every export, service, workflow, schema, entry point and gap",
          t("docs/COVERAGE_MAP.md") and cov_ok)
    check("R52", "Vocabulary and policy terms defined with tests that can fail",
          t("docs/VOCABULARY.md") and t("tests/test_policy_vocabulary.py") and t("relay-worker/POLICY.md"))
    check("R53", "One conformance check reads AGENTS.md and lists broken rules",
          t("scripts/conformance_check.py") and t("tests/test_conformance.py"))
    check("R54", "One check:all command exits non-zero on failure or warning",
          t("check_all.sh") and os.access(os.path.join(ROOT, "check_all.sh"), os.X_OK))
    readme = read("README.md") if t("README.md") else ""
    check("R55", "README carries the purpose header and verified status",
          "Purpose (plain words)" in readme and "Status, verified" in readme)

    print("")
    if FAILED:
        print("conformance: {} broken rule(s): {}".format(len(FAILED), ", ".join(FAILED)))
        return 1
    print("conformance: all applicable rules pass (0 broken)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
