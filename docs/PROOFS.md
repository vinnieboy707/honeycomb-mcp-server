# PROOFS — the repo proof sheet

Each row records one proof with its source and the time it was read.
Times are UTC, from runs on the docs-pass working tree based on
`7b0bc2f6744ffeac11160e763bb6a13156190158`.

| Proof | Result | Source | Read time |
| --- | --- | --- | --- |
| Behaviour, cron, and route checks | 183 pass, 0 fail | `relay-worker/test/fake-kv.test.mjs`, run with `node test/fake-kv.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Keeper token, HMAC, dedupe, retry, history, replay, and pause | 64 pass, 0 fail | `relay-worker/test/keeper.test.mjs`, run with `node test/keeper.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Relay agent token and allowlist | 6 pass, 0 fail | `relay-worker/test/relay-agent.test.mjs`, run with `node test/relay-agent.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Contract check over both Worker source files | 150 pass, 0 fail | `relay-worker/test/regression.test.mjs`, run with `node test/regression.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Component map and route coverage | 186 pass, 0 fail | `relay-worker/test/components.test.mjs`, run with `node test/components.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Trading boundary over both Worker source files | 48 pass, 0 fail | `relay-worker/test/trading.test.mjs`, run with `node test/trading.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Skills folder | 62 pass, 0 fail | `relay-worker/skills/check.mjs`, run with `node skills/check.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Docs, routes, crons, KV keys, config values, proof commit, and gate coverage | 27 pass, 0 fail | `relay-worker/test/docs.test.mjs`, run with `node test/docs.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T12:08:24Z |
| Quoter preflight pass and refuse paths | 7 pass, 0 fail | `relay-worker/test/quoter-preflight.test.mjs`, run with `node test/quoter-preflight.test.mjs` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:32Z |
| Relay gate | exit 0; syntax pass plus nine checks: fake-kv 183, keeper 64, relay-agent 6, regression 150, components 186, trading 48, docs 27, quoter-preflight 7, skills 62; 733 checks pass, 0 fail | `relay-worker/scripts/gate.sh`, run with `sh scripts/gate.sh` from `relay-worker/` on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T12:08:24Z |
| Live route probe | `/health` 200; 16 of 19 built method and path pairs answer with no token; `GET /keeper/history`, `POST /keeper/replay`, and `POST /keeper/pause` return 404 | Plain `GET` and `POST` requests with no token to `https://honeycomb-relay.chronos707.workers.dev`; see `docs/RELAY-LIVE-VS-MAIN.md` | 2026-12-17T06:45:22Z |

## Gates read at the same time

| Gate | Result | Source | Read time |
| --- | --- | --- | --- |
| Relay docs check | 27 pass, 0 fail | `relay-worker/test/docs.test.mjs` | 2026-12-17T12:08:24Z |
| Root README links | present: `relay-worker/README.md`, `docs/RELAY-LIVE-VS-MAIN.md`, live URL | `README.md` | 2026-12-17T07:05:32Z |
| Python unit tests | 309 tests OK | `python3 -m unittest discover -s tests`, run on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:55Z |
| Governance and queue checks | exit 0; governance rules hold with 50 components; queue rules hold with 19 rows | `python3 scripts/check_governance.py` and `python3 scripts/check_queue.py`, run on the working tree based on `7b0bc2f6744ffeac11160e763bb6a13156190158` | 2026-12-17T07:05:55Z |
