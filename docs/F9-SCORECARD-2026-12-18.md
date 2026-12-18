# F9 scorecard — honeycomb-mcp-server — 2026-12-18

| Field | Value |
| --- | --- |
| Repo | `vinnieboy707/honeycomb-mcp-server` |
| Commit audited | `91831476b507e35d518fd7c7420d7c28501f7c1a` |
| Read time | 2026-12-18T10:00:40Z / 2026-12-18 02:00:40 PST |
| F9 score | **78/100** (honest; gaps below) |

## Checks run (read-only, nothing signed or sent)

| Check | Command | Exit | Result |
| --- | --- | ---: | --- |
| Agent rules | `python3 scripts/check_agent_rules.py` | 0 | `check-agent-rules: ok — 5 rule file(s), 3 money folder(s)`; shared skill hashes matched 3 sibling repos |
| Rule tests map | `node scripts/check-rule-tests.mjs` | 0 | `rule-tests: ok — 4 rule(s), 4 with a test, 0 without, 24 test(s) mapped; canary rejected as it must` |
| AST audit | `python3 -c "from honeycomb.audit import audit_code; ... audit_code('.')"` | 0 | 63 files, 14354 lines, 677 findings, `risk_score: 48`; high 14, medium 1, low 12, info 650 |
| Unit tests | `python3 -m unittest discover -s tests -q` | 0 | `Ran 310 tests in 10.769s` — `OK` |

## What passed

- Agent rules and pointers consistent; money folders covered; shared skill files byte-identical with siblings.
- All 4 carried rules have a named test; the canary is rejected as it must be.
- 310 unit tests pass under stdlib `unittest`.
- AST audit parses every file for real (63 files, 0 unreadable).

## Gaps named (why the score is 78, not 100)

- AST audit `risk_score` 48/100: 14 high findings (`except-pass` 14), 1 `os-system`, 1 `todo-marker`, 12 `long-function`, 650 `missing-docstring` info findings; findings capped at 677.
- `pytest` is not installed in this workspace, so tests ran via `python3 -m unittest`; any pytest-only tests or plugins were not exercised.
- `scripts/supabase_audit.py` was not run: it needs a database DSN/connection, which is a secret and outside this read-only audit.
- No live relay deploy check was run as part of F9; it is covered by separate relay docs/proofs.

## Second method / verification

- Check exit codes captured 2026-12-18T10:00:40Z; unit-test run and audit run are separate processes and agree on a clean tree.
- Score reflects command output only; no claim is made for checks not run.
