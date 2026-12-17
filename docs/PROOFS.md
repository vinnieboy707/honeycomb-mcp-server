# PROOFS — the repo proof sheet

Each row records one proof with its source and the time it was read.
Times are UTC, from the test run on `main`.

| Proof | Result | Source | Read time |
| --- | --- | --- | --- |
| `memory_write` | 7 tests pass; full strict suite 308 tests OK | `tests/test_memory_write.py`, run on `ccdba7f378dbab5e3f1bff7b8cedc1e1d175277a` with `python3 -X dev -W error -m unittest discover -s tests -v` | 2026-12-16T20:18:40Z |
| `memory_search` | 1 test passes; full strict suite 308 tests OK | `tests/test_memory_search.py`, run on `ccdba7f378dbab5e3f1bff7b8cedc1e1d175277a` with `python3 -X dev -W error -m unittest discover -s tests -v` | 2026-12-16T20:18:40Z |
| `memory_conflicts` | 1 test passes; full strict suite 308 tests OK | `tests/test_memory_conflicts.py`, run on `ccdba7f378dbab5e3f1bff7b8cedc1e1d175277a` with `python3 -X dev -W error -m unittest discover -s tests -v` | 2026-12-16T20:18:40Z |
| `startup heartbeat` | 1 test passes; full strict suite 309 tests OK | `tests/test_heartbeat.py`, run on `106af7f4526340b246c513624bf9bce2d29fe3dc` with `python3 -X dev -W error -m unittest discover -s tests -v` | 2026-12-16T20:41:07Z |
| `/keeper` token route | 8 tests pass; relay gate 7 checks pass | `relay-worker/test/keeper.test.mjs`, run on `ef24a9f7034b1dfea273f9e8233a7dde28374e5e` with `cd relay-worker && node test/keeper.test.mjs` | 2026-12-16T21:16:18Z |
| `POST /keeper` (`00ba412`) | 6 POST tests pass ("POST /keeper without a token is 401", "POST /keeper with a wrong KEEPER_TOKEN header is 401", "POST /keeper with a wrong bearer token is 401", "POST /keeper with the right KEEPER_TOKEN header is 200 ok", "POST /keeper with the right x-keeper-token header is 200 ok", "POST /keeper with the right bearer token is 200 ok"); 14 tests pass; relay gate 7 checks pass | `relay-worker/test/keeper.test.mjs`, run on `00ba4126d7c3574ce781904d54eb541cb909286d` with `cd relay-worker && node test/keeper.test.mjs` | 2026-12-16T23:32:11Z |
| `health_warning` event (`523fe8c`) | 2 tests pass ("POST /keeper accepts health_warning with the right KEEPER_TOKEN header", "POST /keeper refuses health_warning with an action field"); 16 tests pass; relay gate 7 checks pass | `relay-worker/test/keeper.test.mjs`, run on `523fe8c3e565bdfdc63cbe169347b31e92dfea44` with `cd relay-worker && node test/keeper.test.mjs` | 2026-12-16T23:32:11Z |
| `health_warning` high priority (`6dfde1d`) | 1 test passes ("POST /keeper pushes health_warning at high priority"); 17 tests pass; relay gate 7 checks pass | `relay-worker/test/keeper.test.mjs`, run on `6dfde1d814865a4b1bcd5a7b119557ea6bf94ef3` with `cd relay-worker && node test/keeper.test.mjs` | 2026-12-16T23:56:02Z |
| Relay route list (`36d8c17`) | 1 test passes ("routes:docs-COMPONENTS"); 157 components checks pass; relay gate 7 checks pass | `relay-worker/test/components.test.mjs`, run on `36d8c1705cd11707bec1900218ce4be6e1206266` with `cd relay-worker && node test/components.test.mjs` | 2026-12-17T00:30:24Z |
| relay-agent token test | 6 tests pass; relay gate 7 checks pass | `relay-worker/test/relay-agent.test.mjs`, run on `ef24a9f7034b1dfea273f9e8233a7dde28374e5e` with `cd relay-worker && node test/relay-agent.test.mjs` | 2026-12-16T21:16:18Z |
| Relay gate (`e52d3ce`) | exit 0; 7 checks pass: fake-kv 183 pass, 0 fail; keeper 17 pass, 0 fail; relay-agent 6 pass, 0 fail; regression 150 pass, 0 fail; components 157 pass, 0 fail; trading 48 pass, 0 fail; skills 62 pass, 0 fail | `relay-worker/scripts/gate.sh`, run on `e52d3ce599714c5f21266ece07407112c4b1d94a` with `cd relay-worker && sh scripts/gate.sh` | 2026-12-17T01:01:52Z |
| Proof sheet check (`167441d`) | 1 test passes ("proofs:commit-rows"); 158 components checks pass; relay gate 7 checks pass | `relay-worker/test/components.test.mjs`, run on `167441d63aae78fe261605a73b884e88c191ba5e` with `cd relay-worker && node test/components.test.mjs` | 2026-12-17T01:24:04Z |

## Gates read at the same time

| Gate | Result | Source | Read time |
| --- | --- | --- | --- |
| Syntax | exit 0 | `python3 -m compileall -q honeycomb scripts tests` | 2026-12-16T20:18:40Z |
| Queue | exit 0, queue rules hold | `python3 scripts/check_queue.py` | 2026-12-16T20:18:40Z |
| Governance | exit 0, governance rules hold | `python3 scripts/check_governance.py` | 2026-12-16T20:18:40Z |
| Secret scan | exit 0, 3 tests OK (1 skipped) | `tests.test_rule_r1.TestSecretScan` | 2026-12-16T20:18:40Z |
| Agent rules | exit 0, 5 rule files and 3 money folders | `python3 scripts/check_agent_rules.py` | 2026-12-16T20:18:40Z |
| Canon | exit 0, every claim row carries a URL and a date | `python3 scripts/check_canon.py` | 2026-12-16T20:18:40Z |
