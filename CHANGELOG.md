# Changelog

All notable changes to this repository are written here.
The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- R-SEC-1 (security): the HTTP server binds 127.0.0.1 by default, refuses a non-loopback bind without `HONEYCOMB_HTTP_TOKEN` (16+ characters), requires `Authorization: Bearer <token>` on POST /mcp, /chat, /messages, GET /sse and DELETE /mcp whenever a token is set, and sends CORS headers only for origins listed in `HONEYCOMB_CORS_ORIGINS` (no more `*`). install.sh and the systemd unit follow `HONEYCOMB_HOST`; the Docker image needs the token to start. An unknown SSE session now closes the connection so its unread body is never parsed as a request.
- R-MAIN-1: relay gate step 1 parses `relay-worker/src/*.js` as ES modules (`node --input-type=module --check`), so a syntax error there stops the gate at step 1 instead of passing it.
- R-SEC-3: relay tests now refuse a prefix of RELAY_TOKEN and a longer token (bearer and `?token=`), so removing the length check in `same()` turns the relay gate red.
- R-REL-5: `scripts/run_chaos_suite.py` now FAILs a missing or crashing scenario; SKIP only when the scenario exits 2 and prints `RESULT: SKIP` (a deleted scenario used to pass the suite).
- Kit 1.0.4: the pre-push hook checks only the commits a push brings, so merging main into a branch no longer blocks the push.

### Added

- Handoff kit 1.1.0: Claude's final pass (tools can break, tests can fail, files do what they say) gates every
- Handoff kit 1.1.1: the Python canary lands after a module docstring (it was inside it, so those test files looked unable to fail), mutants are planted only in code (never in comments, strings or docstrings), the mutant sample stays the same while the code is unchanged, long runs print progress, and docs may name `FINAL.md` and release-time files.
- Handoff kit 1.2.0: the final pass also checks every public function: it says what it does (comment, docstring or NatSpec), a test calls it, and every function the docs name exists (`final-pass <version> --only functions`).
- Handoff kit 1.2.1: the function check treats a script with no exports (a browser page, a CLI) as all public, and counts Solidity errors, events and modifiers, interface functions and SQL functions as defined when the docs name them.
  release; Freebuff pushes straight to main and the push must parse.
- Shared Claude + Freebuff handoff protocol (kit 1.0.0): `.agents/handoff.mjs`, git hooks in `.githooks/`,
  the ledger `OPEN-WORK.json`, handoff entries under `handoff/log/`, and the release gate
  `node .agents/handoff.mjs release-check <version>` with this repo's gates in `.agents/config.json`.
- `CONTRIBUTING.md`, `RELEASING.md`, `SECURITY.md`, `handoff/README.md`, and section 0 of `AGENTS.md`.
