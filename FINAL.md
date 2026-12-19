# FINAL — honeycomb-mcp-server

**Draft for Chenzo to edit.** Every line below is taken from this repository's own files, and each claim names
the file it comes from. Nothing here is a decision: what `final` means is Chenzo's to set (`RELEASING.md`, "The
`final` branch"). Measured on 2026-12-18 against `main` at `cdd5526`.

## Goal

- "This repo is the Honeycomb MCP server. It serves tools over the Model Context Protocol, routes a chat prompt to
  one action, runs the council vote check and keeps the vault. It also holds the Supabase relay worker and the SQL
  that shapes the ledger, the vote chain and the secrets." (`AGENTS.md`)
- One process serves both transports, stdio for local agent clients and HTTP/SSE on the given port (`/mcp`,
  `/sse`), plus the browser terminal at `/ui`, launched by `python3 honeycomb_mcp_server.py --hybrid 8080`, with
  "no third-party package to install". (`README.md`, "What this is"; `requirements.txt`)
- The relay is "a small mailbox and alert relay on Cloudflare Workers … It does not sign or send transactions. It is
  not an autonomous agent." (`relay-worker/README.md`)

## Objective

- Carry the build from the two canon documents, `HONEYCOMB-v22-mindstate.md` (v22.0.0-real-execution) and
  `HONEYCOMB-runbook-v15.md` (v15.0.0-master-canon), archived in `canon/`. (`README.md`, "What this is"; version
  line `22.0.0-real-execution · runbook 15.0.0-master-canon`)
- Prove each item in the "Still not proven, because this host cannot" list on real hardware: a real systemd user
  session on `vdizzle`, `gh`-authenticated cloning, Docker/compose, the UI on a phone, a live dRPC call, and a real
  systemd timer run (S-08, Q-014). (`README.md`)
- Bring the relay from its mainnet sheet to all GREEN: live routes (16 of 19 pairs answered at the last probe),
  behind-auth features, phone push, daily mail, KV and AI bindings, Supabase SQL, KV backup (RED) and rollback.
  (`relay-worker/MAINNET.md`)
- Run the sessions S-00 to S-14 to their exit gates (`docs/SESSIONS.md`) and close the queue: 24 rows today, 9
  `done`, 2 `next`, 7 `queued`, 2 `open`, 4 `blocked` (`docs/QUEUE.md`).

## Vision

- A tool that moves money waits for Chenzo; "The one exception is a trade that passed its vote, has good numbers,
  and has gas plus a fresh quote." (`AGENTS.md`, Hard stops)
- Every advertised tool answers, every argument is checked against its schema, a refusal is not an empty result, and
  no tool prints a credential; "a doc cannot promise a number the server does not have." (`README.md`, "What works,
  and is proven" and "Test run")
- Prompts with no implementation get `HTTP 422` and execute nothing. (`README.md`, "Refusal")
- Secrets go through one door, `cell_secret_get()`; "Names and decisions go in a log. Values never do."
  (`AGENTS.md`, Four facts)

## Definition of the finished product

- **Finished** is "Every item on the exit gate of its session is true, each with evidence, and the session's named
  verify command exited 0 twice under one trace id." **Complete** is "Finished, and deployed to its target, and an
  outside check passes … and the row in `COMPONENTS.md` carries the date and the evidence." (`docs/VOCABULARY.md`)
- The product is finished when every session in `docs/SESSIONS.md` meets its exit gate, every row of
  `docs/COMPONENTS.md` is `complete` (deployed, answered one real request from outside the process, dated, with
  evidence), every line of `relay-worker/MAINNET.md` is GREEN, and the README's "Still not proven" list is empty.
- It keeps the hard stops: R1 and R2 apply everywhere (`AGENTS.md`), and the four facts stay fixed: Base 8453, the
  live contract read only, the publicnode RPC first, secrets only through `cell_secret_get()` (`AGENTS.md`).
- Strict mode: "If a strict flag turns a passing suite red, that is a finding, not a reason to drop the flag."
  (`.github/workflows/verify.yml`, quoting `docs/COUNCIL.md` 10.1)

## Strictest build

This branch adds the strictest settings the repo does not have yet. They are development tools only: none is
imported at run time, so `requirements.txt` stays empty. Whether they stay is Chenzo's call.

| Setting | File | What it turns on |
|---|---|---|
| ruff, every rule | `ruff.toml` | `select = ["ALL"]` for Python 3.12 (the `Dockerfile` base image is `python:3.12-slim`); only `D203`, `D213` and `COM812` are off, because ruff reports them as conflicting with `D211`, `D212` and its formatter |
| mypy strict | `mypy.ini` | `strict = True` plus `warn_unreachable`, `extra_checks` and eight extra error codes (`ignore-without-code`, `redundant-expr`, `truthy-bool`, `truthy-iterable`, `possibly-undefined`, `unused-awaitable`, `explicit-override`, `mutable-override`) |
| pyright strict | `pyrightconfig.json` | `typeCheckingMode: strict` plus ten report settings raised to error (import cycles, implicit override, unused call result, uninitialised instance variables, missing super call and more) |
| tests, strictest | `.agents/config.json` | `python3 -X dev -X warn_default_encoding -W error -m unittest discover -s tests`: an `open()` without an explicit encoding becomes an error |

The gates in `.agents/config.json` on this branch are main's gates plus `python-tests-strictest`, `mypy-strict` and
`pyright-strict`. The `ruff` gate keeps its command (`ruff check --no-cache .`), which reads `ruff.toml` here and so
runs every rule instead of the default set.

## Gap to final

The full task list to 100 of 100, with owners, verify lines and check times, is `READINESS.md` (generated
2026-12-19T04:34:00Z on `4cdebc7`, score 43 of 100, 46 tasks).

What fails today on this branch (2026-12-18, Python 3.13.18, Node 22.24.0, ruff 0.16.9, mypy 2.3.1, pyright 1.1.414):

| Gate or check | Result today |
|---|---|
| `ruff` (every rule) | exit 1, 4585 findings (900 fixable); on `main` with the default rules: 1018 |
| `mypy-strict` | exit 1, 932 errors in 49 of 64 files |
| `pyright-strict` | exit 1, 1938 errors in 60 of 64 files |
| `python-tests-strictest` | exit 1, 16 errors in 315 tests, from `open()` without an encoding (`EncodingWarning`) |
| strict audit (`node .agents/handoff.mjs audit --all`) | 13 bare `except: pass` in repo code; 2 false positives that are deliberate test data: `relay-worker/test/fixtures/main-vp-release/malformed.json` (malformed on purpose) and the kit's own sample at `.agents/test/handoff.test.mjs:291` |
| `release-check` row 7, required files | `LICENSE` is missing (owner's choice) |
| unclosed SQLite connections | the strict suite prints `ResourceWarning: unclosed database` 167 times and still exits 0, because Python cannot turn a warning raised in a destructor into a failure from the command line |
| JavaScript lint | none: `relay-worker/` JavaScript is syntax-checked (`node --check`) and tested, not linted; there is no `package.json` to pin a linter |
| proofs and deploys | the README's "Still not proven" list, the relay's NOT CHECKED and RED lines (`relay-worker/MAINNET.md`), and the 15 queue rows that are not `done` (`docs/QUEUE.md`) |

Passing today on this branch: `python-syntax`, `python-tests-strict`, `queue-rules`, `governance-rules`,
`agent-rules`, `canon-claims`, `checkpoints`, `database-snapshot`, `secret-scan`, `relay-gate`, `chaos-suite`,
`handoff-selftest`, `handoff-ledger`.

## Building final together (Claude and Freebuff)

- **Each gap is a ledger item.** Every row of "Gap to final" and every failing line of the final pass is a
  `final-…` item in `OPEN-WORK.json` (final-pass findings are `final-pass-…` items), claimed on `main` with
  `node .agents/handoff.mjs claim <id> --agent <you>` like any other item. One agent holds an item at a time.
- **Fixes land on `main`.** Freebuff pushes its fixes straight to `main` (the push must parse and hold no conflict
  marker); Claude works on a `claude/<item>` branch and opens a pull request into `main`. Neither works on `final`
  directly except to bring `main` in.
- **Whoever closes a gap brings it into `final`.** Merge `main` into `final` on a branch, update the gap's row in
  "Gap to final" with the command run and its result, write a handoff note for the commit
  (`node .agents/handoff.mjs note …`), and open the pull request with base `final`.
- **Freebuff checks where final stands** with `node .agents/handoff.mjs final-pass final --agent freebuff --dry` and
  writes what it sees as the `next` of its note. The final pass here is stricter than on `main`: every mutant kill
  rate must reach 90%, with five mutants per file over up to forty files.
- **Claude records the pass** (`node .agents/handoff.mjs final-pass final --agent claude`) only when the "Gap to
  final" table is empty and the dry run is green, and commits the record with a handoff note.
- **The goal text above stays a draft** until Chenzo approves it. Neither agent rewrites Goal, Objective, Vision or
  the Definition of the finished product; a proposed change goes in a handoff note for Chenzo.

## Final pass on final today

`node .agents/handoff.mjs final-pass final --agent claude --dry --list` on this branch at `c84293c` (2026-12-19,
32 minutes, run with no outside network; minKill 0.9, 5 mutants per file, up to 40 files):

```
✓ tool handoff check     broke as it should (exit 1)
✓ tool queue-rules       broke as it should (exit 1)
✓ tool governance-rules  broke as it should (exit 1)
✓ tool agent-rules       broke as it should (exit 1)
✓ tool canon-claims      broke as it should (exit 1)
✓ tool database-snapshot broke as it should (exit 2)
✓ tool rule-tests map    broke as it should (exit 1)
✓ tool relay-gate        broke as it should (exit 13)
✗ tool chaos-suite       cannot break: exit 0 with broken input (0 scenario(s) failed)
✗ tests python-unittest  17 test file(s) cannot fail; caught 76 of 161 mutants (47%, needs 90%)
✗ tests relay-worker     caught 39 of 65 mutants (60%, needs 90%)
✗ files do what they say 1 file without a purpose line; 20 files no test names; 119 doc references point at nothing
```

All five planted bugs were caught. The 17 test files that "cannot fail" are a kit fault (the canary lands inside a
multi-line module docstring); placed after the docstring, all 21 go red. Each failing line is a `final-pass-…` item
in `OPEN-WORK.json` on `main`.
