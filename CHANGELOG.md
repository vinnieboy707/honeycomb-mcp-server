# Changelog

All notable changes to this repository are written here.
The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- Kit 1.0.4: the pre-push hook checks only the commits a push brings, so merging main into a branch no longer blocks the push.

### Added

- m289: traced the error path and found no `public.error_log` writer in `honeycomb-mcp-server`: `GET /errors` in `relay-worker/src/index.js` is read-only, `relay-agent` has no `error_log` table, and `honeycomb/cell_log.py` writes `public.cell_log` through `cell_log_write` (with a silent local SQLite fallback in `client_from_env`). The one real `error_log` client `writeError` lives in aave-keeper-base `src/error-log.mjs` and has no production call site, so the exact reason a live error does not land is a missing call site. `relay-worker/test/error-path.test.mjs` sends one fake error through that client (vendored verbatim in `test/helpers/error-log.mjs`) to a fake Supabase fetch, asserts `project`, `kind`, `severity`, `subject`, `detail` and `source`, and guards loud `FAILED` reasons on a failed write. Red proof: swallowing the fetch error made the test exit 1; restored, exit 0. Gate includes the new test.
- m287: `relay-worker/scripts/deploy-and-prove.sh` deploys `honeycomb-relay` with pinned `wrangler@4`, then proves `GET /errors` live: no token expects 401, wrong token expects 401, right `RELAY_TOKEN` expects 200, and any other answer prints a `FAIL` line and exits 1. It reads `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `RELAY_TOKEN` from the environment only, refuses with exit 1 and a names-only message when any is missing, and never prints a secret. `--dry-run` runs the three live checks only. `docs/DEPLOY.md` holds the single-line command. Dry-run against the live Worker reported HTTP 404 on all three checks and exited 1; no deploy ran.
- m285: `relay-worker/package.json` pins `eslint` 10.17.0 and `@eslint/js` 10.0.1 with a `package-lock.json`, and `eslint.config.js` lints the Worker, tests, scripts and skills with the recommended rules plus Worker/Node globals. All 67 findings were fixed (unused imports and constants removed, one control-regex line and two rules documented as off with reasons). `npm run lint` runs inside `relay-worker/scripts/gate.sh` as step 2 and in the relay CI workflow, and exits non-zero on any error. Red proof: one unused constant made lint exit 1 and the gate exit 2; restored, both exit 0.
- m280: `relay-worker/test/errors-route-guard.test.mjs` proves the `GET /errors` guard locally with the repo harness and dummy env strings only: no token answers 401, a wrong token answers 401, and the correct dummy token reaches the dummy `SUPABASE_URL` and answers 200 or the real upstream error with the reason in the body. Wired into `relay-worker/scripts/gate.sh`. Red proof: loosening `relayTokenOk` made the tokenless check exit 1; restored, it exits 0. No deploy ran; the live Worker still answers 404 on `/errors`.
- m271: `relay-worker/README.md` has a secret presence table for the relay Worker: every needed name, where it goes, whether it was set in the m271 workspace env, and the exact spelling found. None of the relay, Supabase, Cloudflare, or keeper names was present in the workspace env, so no alias code change was made and no deploy ran. Read time: 2026-12-22 01:38 PST.
- m268: `relay-worker/test/errors-route.test.mjs` now fails when `GET /errors` is removed, when `relayTokenOk` stops reading `RELAY_TOKEN`, or when it accepts a keeper-only token. `relay-worker/README.md` has a short deploy steps list with the exact secret names (`SUPABASE_URL`, a Supabase service key, `RELAY_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`), where each goes, and the one-line deploy command. No deploy was run.
- m256: relay Worker token split test `relay-worker/test/token-split.test.mjs` is in the gate. It proves `/keeper*` refuses `RELAY_TOKEN` (401) and accepts `KEEPER_TOKEN`, `/note` and `/errors` refuse `KEEPER_TOKEN` (401) and accept `RELAY_TOKEN`, and no code or doc names the missing token env var. Source: deployed Worker version `dd2004f1` env names; read time: 2026-12-21 15:17 PT.
- m262: relay Worker `GET /errors?since=<ISO>` reads `public.error_log` rows newest first (fallback `public.cell_log`) for `RELAY_TOKEN` holders. It is read-only, needs `SUPABASE_URL` and a Supabase service key, and `test/errors-route.test.mjs` is in the gate.
- Handoff kit 1.1.0: Claude's final pass (tools can break, tests can fail, files do what they say) gates every
- Handoff kit 1.1.1: the Python canary lands after a module docstring (it was inside it, so those test files looked unable to fail), mutants are planted only in code (never in comments, strings or docstrings), the mutant sample stays the same while the code is unchanged, long runs print progress, and docs may name `FINAL.md` and release-time files.
- Handoff kit 1.2.0: the final pass also checks every public function: it says what it does (comment, docstring or NatSpec), a test calls it, and every function the docs name exists (`final-pass <version> --only functions`).
- Handoff kit 1.2.1: the function check treats a script with no exports (a browser page, a CLI) as all public, and counts Solidity errors, events and modifiers, interface functions and SQL functions as defined when the docs name them.
  release; Freebuff pushes straight to main and the push must parse.
- Shared Claude + Freebuff handoff protocol (kit 1.0.0): `.agents/handoff.mjs`, git hooks in `.githooks/`,
  the ledger `OPEN-WORK.json`, handoff entries under `handoff/log/`, and the release gate
  `node .agents/handoff.mjs release-check <version>` with this repo's gates in `.agents/config.json`.
- `CONTRIBUTING.md`, `RELEASING.md`, `SECURITY.md`, `handoff/README.md`, and section 0 of `AGENTS.md`.
