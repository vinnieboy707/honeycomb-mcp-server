# PROOFS — the repo proof sheet

Each row records one proof with its source and the time it was read.
Times are UTC, from runs on the docs-pass working tree based on
`2f8e6faa4dd6add1d13823e9d9bf129843e2e56c`.

| Proof | Result | Source | Read time |
| --- | --- | --- | --- |
| Behaviour, cron, and route checks | 211 pass, 0 fail | `relay-worker/test/fake-kv.test.mjs`, run with `node test/fake-kv.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Keeper token, HMAC, dedupe, retry, history, replay, and pause | 73 pass, 0 fail | `relay-worker/test/keeper.test.mjs`, run with `node test/keeper.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Relay agent token and allowlist | 6 pass, 0 fail | `relay-worker/test/relay-agent.test.mjs`, run with `node test/relay-agent.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Contract check over both Worker source files | 150 pass, 0 fail | `relay-worker/test/regression.test.mjs`, run with `node test/regression.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Component map and route coverage | 198 pass, 0 fail | `relay-worker/test/components.test.mjs`, run with `node test/components.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Trading boundary over both Worker source files | 48 pass, 0 fail | `relay-worker/test/trading.test.mjs`, run with `node test/trading.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Skills folder | 62 pass, 0 fail | `relay-worker/skills/check.mjs`, run with `node skills/check.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Docs, routes, crons, KV keys, config values, proof commit, silent catches, array fallbacks, error markers, and gate coverage | 29 pass, 0 fail | `relay-worker/test/docs.test.mjs`, run with `node test/docs.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Quoter preflight pass, refuse, all-route, skipped and failed paths | 26 pass, 0 fail | `relay-worker/test/quoter-preflight.test.mjs`, run with `node test/quoter-preflight.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Intent gate pass and refuse paths | 44 pass, 0 fail; red proof for the 15-minute window and the 30 bps floor gave 41 pass, 3 fail each, then restored green | `relay-worker/test/intent-gate.test.mjs`, run with `node test/intent-gate.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Intent preflight Supabase, quote and fixture paths | 23 pass, 0 fail; red proof for a quote older than 15 minutes gave 21 pass, 2 fail and for an edge under 30 bps gave 22 pass, 1 fail, then restored green | `relay-worker/test/intent-preflight.test.mjs`, run with `node test/intent-preflight.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Main VP release loader pass, refusal, preflight and source-guard paths | 21 pass, 0 fail | `relay-worker/test/main-vp-release.test.mjs`, run with `node test/main-vp-release.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Main VP release loader red proof: expired release refused | Expiry check disabled: the expired and at-expiry fixtures passed, the test gave 19 pass, 2 fail, exit 1; restored 21 pass, 0 fail | `relay-worker/test/main-vp-release.test.mjs` with the expiry comparison in `../scripts/main-vp-release.mjs` disabled, then restored | 2026-12-17T17:32:50Z |
| Main VP release loader red proof: wrong route refused | Route match check disabled: the wrong-route fixture passed, the test gave 20 pass, 1 fail, exit 1; restored 21 pass, 0 fail | `relay-worker/test/main-vp-release.test.mjs` with the route match check in `../scripts/main-vp-release.mjs` disabled, then restored | 2026-12-17T17:32:50Z |
| Real intent preflight, live intent row and live quote | `REFUSE STALE_QUOTE: proposal decision is 449770033 ms old, above VOTE_WINDOW_MS 900000 ms`, exit 1 | `scripts/intent-preflight.mjs` run on a fixture holding the live `chain_trade_intents` row for proposal 5 (dated 2026-12-12) read through the connected Supabase read-only query, with the quote fetched live; `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` were not set in the shell | 2026-12-17T16:34:48Z |
| Relay gate | exit 0; syntax pass plus twelve checks: fake-kv 211, keeper 73, relay-agent 6, regression 150, components 198, trading 48, docs 29, quoter-preflight 26, intent-gate 44, skills 62, intent-preflight 23, main-vp-release 21; 891 checks pass, 0 fail | `relay-worker/scripts/gate.sh`, run with `sh scripts/gate.sh` from `relay-worker/` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-17T17:32:50Z |
| Live route probe | `/health` 200; 16 of 19 built method and path pairs answer with no token; `GET /keeper/history`, `POST /keeper/replay`, and `POST /keeper/pause` return 404 | Plain `GET` and `POST` requests with no token to `https://honeycomb-relay.chronos707.workers.dev`; see `docs/RELAY-LIVE-VS-MAIN.md` | 2026-12-17T06:45:22Z |
| Relay token fail-closed guard, no token and wrong token refused | 6 pass, 0 fail, exit 0; red proof: making `relayTokenOk` return true without checking the bearer token made the tokenless and wrong-token checks fail, 2 pass, 4 fail, exit 1; restored, 6 pass, 0 fail, exit 0 | `relay-worker/test/relay-token-fail-closed.test.mjs`, run with `node test/relay-token-fail-closed.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-23T11:50:59Z |
| Relay Supabase write error guard, loud 5xx and never ok or zero | 6 pass, 0 fail, exit 0; red proof: making the failed-write branch answer `201 {"ok":true,"id":0}` made the test fail, 1 pass, 5 fail, exit 1; restored, 6 pass, 0 fail, exit 0 | `relay-worker/test/relay-write-supabase-error.test.mjs`, run with `node test/relay-write-supabase-error.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-23T11:50:59Z |
| Relay refused write loud guard, 401, no Supabase write, loud error log | 8 pass, 0 fail, exit 0; red proof: dropping the refusal `console.error` line made the loud-log checks fail, 6 pass, 2 fail, exit 1; restored, 8 pass, 0 fail, exit 0 | `relay-worker/test/relay-refused-write-loud.test.mjs`, run with `node test/relay-refused-write-loud.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-23T13:52:00Z |
| Relay refusal-not-success guard, refused write never success and failed read never zero or empty | 14 pass, 0 fail, exit 0; red proofs: making the refused write answer `201 {"ok":true,"id":0}` made 12 pass, 2 fail, exit 1; making a failed read answer `200 {"ok":true,"count":0,"errors":[]}` made 8 pass, 6 fail, exit 1; restored, 14 pass, 0 fail, exit 0 | `relay-worker/test/relay-refusal-not-success.test.mjs`, run with `node test/relay-refusal-not-success.test.mjs` on the working tree based on `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c` | 2026-12-23T13:52:00Z |

## Gates read at the same time

| Gate | Result | Source | Read time |
| --- | --- | --- | --- |
| Relay docs check | 29 pass, 0 fail | `relay-worker/test/docs.test.mjs` | 2026-12-17T17:32:50Z |
| Root README links | present: `relay-worker/README.md`, `docs/RELAY-LIVE-VS-MAIN.md`, live URL | `README.md` | 2026-12-17T17:32:50Z |
| Python unit tests | 309 tests OK | `python3 -m unittest discover -s tests`, last run on commit `7b0bc2f6744ffeac11160e763bb6a13156190158`; not rerun in this pass | 2026-12-17T07:05:55Z |
| Governance and queue checks | exit 0; governance rules hold with 50 components; queue rules hold with 19 rows | `python3 scripts/check_governance.py` and `python3 scripts/check_queue.py`, last run on commit `7b0bc2f6744ffeac11160e763bb6a13156190158`; not rerun in this pass | 2026-12-17T07:05:55Z |

## Full suite run 2026-12-23 (PT)

Main was already an ancestor of `claude/ready-fixes-1` (0 commits behind, 0 merge conflicts), so no merge ran.
Run time: 2026-12-23 05:51:22 to 05:51:57 PST. No CI ran: the GitHub account has a billing lock.

| Check | Command | Exit code | Time (PT) |
| --- | --- | --- | --- |
| Relay lint | `npm run lint` in `relay-worker/` | 0 | 2026-12-23 05:51:22 PST |
| Relay gate | `sh scripts/gate.sh` in `relay-worker/` (syntax, lint, route proof, 30 test checks; gate clear, 32 checks passed) | 0 | 2026-12-23 05:51:22 PST |
| Python syntax | `python3 -m compileall -q honeycomb scripts tests` | 0 | 2026-12-23 05:51:22 PST |
| Python unit tests, strict | `python3 -X dev -W error -m unittest discover -s tests` (350 tests, OK) | 0 | 2026-12-23 05:51:22 PST |
| Queue check | `python3 scripts/check_queue.py` (queue rules hold) | 0 | 2026-12-23 05:51:22 PST |
| Governance check | `python3 scripts/check_governance.py` (governance rules hold, 50 components) | 0 | 2026-12-23 05:51:22 PST |
| Secret scan | `python3 -m unittest tests.test_rule_r1.TestSecretScan` (3 tests, OK) | 0 | 2026-12-23 05:51:22 PST |
| Rule-test map | `node scripts/check-rule-tests.mjs` (4 rules, 24 tests mapped, canary rejected) | 0 | 2026-12-23 05:51:22 PST |
| Agent rules check | `python3 scripts/check_agent_rules.py` (ok, 5 rule files, 3 money folders) | 0 | 2026-12-23 05:51:22 PST |
| Canon check | `python3 scripts/check_canon.py` (ok, every claim row carries a URL and a date) | 0 | 2026-12-23 05:51:22 PST |

The Python checks above are the five steps of the repo's verify workflow in `.github/workflows/verify.yml`, run by hand because CI cannot start.
