# COVERAGE_MAP — honeycomb-mcp-server

Owner: Freebuff. Read 2026-12-31 from the live tree. Lists every exported function, service,
workflow, database schema and app entry point, its covering test or GAP, and AGENTS.md rules.

## Exported functions

| File | Export | Line | Test coverage |
| --- | --- | --- | --- |
| `honeycomb/audit.py` | `iter_python_files` | 29 | GAP |
| `honeycomb/audit.py` | `audit_source` | 59 | GAP |
| `honeycomb/audit.py` | `audit_code` | 154 | covered |
| `honeycomb/cell_log.py` | `env_digest` | 79 | covered |
| `honeycomb/cell_log.py` | `client_from_env` | 494 | GAP |
| `honeycomb/council.py` | `canonical` | 132 | covered |
| `honeycomb/council.py` | `chain_material` | 147 | GAP |
| `honeycomb/council.py` | `chain_hash` | 153 | covered |
| `honeycomb/council.py` | `votes_needed` | 159 | covered |
| `honeycomb/drpc.py` | `mask_secret` | 81 | covered |
| `honeycomb/drpc.py` | `redact_tree` | 104 | covered |
| `honeycomb/drpc.py` | `token_from_env` | 130 | covered |
| `honeycomb/drpc.py` | `clients` | 381 | covered |
| `honeycomb/drpc.py` | `presence` | 389 | covered |
| `honeycomb/drpc.py` | `overview` | 399 | covered |
| `honeycomb/drpc.py` | `configuration` | 450 | covered |
| `honeycomb/envfile.py` | `home_dir` | 65 | GAP |
| `honeycomb/envfile.py` | `default_paths` | 69 | covered |
| `honeycomb/envfile.py` | `parse_env_text` | 88 | covered |
| `honeycomb/envfile.py` | `load_env_file` | 140 | covered |
| `honeycomb/envfile.py` | `ensure_env_file` | 202 | covered |
| `honeycomb/envfile.py` | `describe` | 239 | covered |
| `honeycomb/geodesic.py` | `haversine` | 43 | covered |
| `honeycomb/geodesic.py` | `vincenty_inverse` | 70 | GAP |
| `honeycomb/geodesic.py` | `apparent_angular_size` | 176 | GAP |
| `honeycomb/geodesic.py` | `project_pixels` | 193 | GAP |
| `honeycomb/geodesic.py` | `geodesic_calculator` | 219 | covered |
| `honeycomb/heartbeat.py` | `write_heartbeat` | 136 | covered |
| `honeycomb/heartbeat.py` | `startup_heartbeat` | 146 | covered |
| `honeycomb/httpd.py` | `bind_http_server` | 376 | covered |
| `honeycomb/maintenance.py` | `check` | 83 | covered |
| `honeycomb/mcp.py` | `check_arguments` | 61 | covered |
| `honeycomb/memory.py` | `write_memory` | 163 | GAP |
| `honeycomb/memory.py` | `search_memory` | 260 | GAP |
| `honeycomb/memory.py` | `list_memory_conflicts` | 324 | GAP |
| `honeycomb/router.py` | `parse_intent` | 107 | covered |
| `honeycomb/router.py` | `build_plan` | 535 | GAP |
| `honeycomb/scanner.py` | `scan_directory` | 39 | covered |
| `honeycomb/secrets.py` | `load_cell_roles` | 122 | covered |
| `honeycomb/secrets.py` | `client_from_env` | 384 | GAP |
| `honeycomb/ui.py` | `render_ui` | 259 | GAP |
| `honeycomb/updater.py` | `perform_system_update` | 44 | covered |
| `honeycomb/vault.py` | `utc_now_iso` | 64 | GAP |
| `scripts/_harness.py` | `free_port` | 18 | covered |
| `scripts/_harness.py` | `free_port_pair` | 26 | GAP |
| `scripts/_harness.py` | `post_json` | 96 | GAP |
| `scripts/accuracy.py` | `find_root` | 39 | GAP |
| `scripts/accuracy.py` | `load_params` | 52 | covered |
| `scripts/accuracy.py` | `money_claim` | 187 | covered |
| `scripts/accuracy.py` | `send_step` | 210 | covered |
| `scripts/check_agent_rules.py` | `fail` | 54 | covered |
| `scripts/check_agent_rules.py` | `read` | 58 | covered |
| `scripts/check_agent_rules.py` | `line_of` | 63 | GAP |
| `scripts/check_agent_rules.py` | `exists` | 67 | covered |
| `scripts/check_agent_rules.py` | `agent_files` | 71 | GAP |
| `scripts/check_agent_rules.py` | `digest` | 156 | covered |
| `scripts/check_canon.py` | `claim_problems` | 37 | covered |
| `scripts/check_canon.py` | `topic_problems` | 58 | GAP |
| `scripts/check_canon.py` | `check` | 79 | covered |
| `scripts/check_checkpoints.py` | `load_config` | 69 | GAP |
| `scripts/check_checkpoints.py` | `load_manifest` | 77 | GAP |
| `scripts/check_checkpoints.py` | `referenced_paths` | 94 | GAP |
| `scripts/check_checkpoints.py` | `missing_code` | 111 | GAP |
| `scripts/check_checkpoints.py` | `run_row` | 135 | covered |
| `scripts/check_checkpoints.py` | `run_all` | 233 | covered |
| `scripts/check_governance.py` | `read` | 65 | covered |
| `scripts/check_governance.py` | `table_rows` | 70 | covered |
| `scripts/check_governance.py` | `check_vocabulary` | 82 | GAP |
| `scripts/check_governance.py` | `check_banned` | 109 | GAP |
| `scripts/check_governance.py` | `check_sessions` | 123 | GAP |
| `scripts/check_governance.py` | `check_components` | 191 | GAP |
| `scripts/check_queue.py` | `cells_are_valid` | 38 | GAP |
| `scripts/check_queue.py` | `default_path` | 44 | covered |
| `scripts/check_queue.py` | `read_rows` | 49 | GAP |
| `scripts/check_queue.py` | `check` | 82 | covered |
| `scripts/check_queue.py` | `summarise` | 134 | GAP |
| `scripts/conformance_check.py` | `exists` | 35 | covered |
| `scripts/conformance_check.py` | `read` | 39 | covered |
| `scripts/conformance_check.py` | `tracked` | 44 | covered |
| `scripts/conformance_check.py` | `scan_empty_catch` | 49 | GAP |
| `scripts/conformance_check.py` | `check` | 77 | covered |
| `scripts/github_check.py` | `sha256_bytes` | 55 | GAP |
| `scripts/github_check.py` | `sha256_file` | 59 | GAP |
| `scripts/github_check.py` | `require_token` | 64 | covered |
| `scripts/github_check.py` | `contents_path` | 107 | GAP |
| `scripts/github_check.py` | `read_remote` | 111 | GAP |
| `scripts/github_check.py` | `push` | 128 | covered |
| `scripts/github_check.py` | `verify` | 155 | covered |
| `scripts/github_check.py` | `tree` | 173 | covered |
| `scripts/supabase_audit.py` | `gate_before_write` | 95 | covered |
| `scripts/supabase_audit.py` | `classify` | 104 | GAP |
| `scripts/supabase_audit.py` | `snapshot` | 112 | covered |
| `scripts/supabase_audit.py` | `audit` | 142 | covered |
| `scripts/supabase_audit.py` | `counts` | 177 | covered |
| `scripts/supabase_audit.py` | `summary` | 193 | covered |
| `scripts/supabase_audit.py` | `gated_list` | 211 | covered |
| `scripts/supabase_migrate.py` | `sha256_file` | 47 | GAP |
| `scripts/supabase_migrate.py` | `migrations` | 55 | covered |
| `scripts/supabase_migrate.py` | `runner_from` | 118 | GAP |
| `scripts/supabase_migrate.py` | `applied_rows` | 128 | covered |
| `scripts/supabase_migrate.py` | `check` | 137 | covered |
| `scripts/supabase_migrate.py` | `apply` | 157 | covered |
| `scripts/chaos/sqlite_lock_storm.py` | `worker` | 27 | covered |
| `scripts/troubleshooting/check_drpc_tokens.py` | `split` | 41 | covered |
| `scripts/troubleshooting/check_environment.py` | `record` | 26 | covered |
| `scripts/troubleshooting/check_environment.py` | `check_python` | 31 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_sqlite_wal` | 37 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_encoding` | 49 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_writable` | 63 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_ports` | 78 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_git` | 92 | GAP |
| `scripts/troubleshooting/check_environment.py` | `check_systemd` | 102 | GAP |
| `scripts/troubleshooting/free_port.py` | `port_in_use` | 23 | GAP |
| `scripts/troubleshooting/free_port.py` | `listeners_via_ss` | 35 | GAP |
| `scripts/troubleshooting/free_port.py` | `listeners_via_proc` | 47 | GAP |
| `scripts/troubleshooting/verify_manifest_packages.py` | `package_name` | 23 | GAP |
| `honeycomb_mcp_server.py` | `harden_streams` | 61 | covered |
| `honeycomb_mcp_server.py` | `lan_addresses` | 72 | covered |
| `honeycomb_mcp_server.py` | `print_banner` | 94 | covered |
| `honeycomb_mcp_server.py` | `serve_stdio` | 136 | covered |
| `honeycomb_mcp_server.py` | `build_parser` | 162 | covered |
| `pickle_rick_terminal.py` | `harden_streams` | 23 | covered |
| `pickle_rick_terminal.py` | `send` | 32 | covered |
| `relay-worker/src/core-base.js` | `MAX_LIST` | 0 | GAP |
| `relay-worker/src/core-base.js` | `AI_MODEL` | 0 | covered |
| `relay-worker/src/core-base.js` | `AI_MODEL_SCOUT` | 0 | GAP |
| `relay-worker/src/core-base.js` | `AI_MODEL_QWEN` | 0 | GAP |
| `relay-worker/src/core-base.js` | `EMBED_MODEL` | 0 | covered |
| `relay-worker/src/core-base.js` | `MAX_PROMPT` | 0 | GAP |
| `relay-worker/src/core-base.js` | `MAX_EMBED_TEXTS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `MAX_EMBED_CHARS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `LEVELS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `DAILY_CRON` | 0 | GAP |
| `relay-worker/src/core-base.js` | `WATCH_CRON` | 0 | GAP |
| `relay-worker/src/core-base.js` | `BEAT_KEY` | 0 | GAP |
| `relay-worker/src/core-base.js` | `BEAT_STALE_MS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `OUTBOUND_TIMEOUT_MS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `DAY_KEY_PREFIX` | 0 | GAP |
| `relay-worker/src/core-base.js` | `PROJECT_DEFAULT` | 0 | GAP |
| `relay-worker/src/core-base.js` | `PROJECT_PATTERN` | 0 | GAP |
| `relay-worker/src/core-base.js` | `LOOP_KINDS` | 0 | covered |
| `relay-worker/src/core-base.js` | `LOOP_SEVERITY` | 0 | GAP |
| `relay-worker/src/core-base.js` | `LOOP_FAIL_PREFIX` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_CRON` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_PREFIX` | 0 | GAP |
| `relay-worker/src/core-base.js` | `SWAP_TOPIC` | 0 | covered |
| `relay-worker/src/core-base.js` | `USDC_BASE` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HUNTER_SEARCH` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HUNTER_QUERY` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HUNTER_POOLS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HUNTER_MIN_LIQUIDITY` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HUNTER_MIN_VOLUME` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_MAX_POOLS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `POOL_META_PREFIX` | 0 | GAP |
| `relay-worker/src/core-base.js` | `POOL_META_TTL` | 0 | GAP |
| `relay-worker/src/core-base.js` | `PICK_KEY` | 0 | GAP |
| `relay-worker/src/core-base.js` | `PICK_TTL` | 0 | GAP |
| `relay-worker/src/core-base.js` | `SELECTOR_TOKEN0` | 0 | GAP |
| `relay-worker/src/core-base.js` | `SELECTOR_TOKEN1` | 0 | GAP |
| `relay-worker/src/core-base.js` | `SELECTOR_DECIMALS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `SELECTOR_FEE` | 0 | GAP |
| `relay-worker/src/core-base.js` | `HOUR_SECONDS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `BLOCK_SECONDS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_CHUNK_BLOCKS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_MAX_CHUNKS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CANDLE_TTL` | 0 | GAP |
| `relay-worker/src/core-base.js` | `OPERATOR_MIN_WEI` | 0 | GAP |
| `relay-worker/src/core-base.js` | `OWNER_MIN_WEI` | 0 | GAP |
| `relay-worker/src/core-base.js` | `GAS_LOW_GWEI` | 0 | GAP |
| `relay-worker/src/core-base.js` | `RPC_URLS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `KEEPER_LOGS` | 0 | covered |
| `relay-worker/src/core-base.js` | `KEEPER_OPERATOR` | 0 | GAP |
| `relay-worker/src/core-base.js` | `KEEPER_OWNER` | 0 | GAP |
| `relay-worker/src/core-base.js` | `KEEPER_DEPTH` | 0 | GAP |
| `relay-worker/src/core-base.js` | `AAVE_POOL` | 0 | covered |
| `relay-worker/src/core-base.js` | `LIQ_TOPIC` | 0 | covered |
| `relay-worker/src/core-base.js` | `DAY_BLOCKS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `CHUNK_BLOCKS` | 0 | GAP |
| `relay-worker/src/core-base.js` | `OPERATOR_LOWER` | 0 | GAP |
| `relay-worker/src/core-base.js` | `json` | 0 | covered |
| `relay-worker/src/core-base.js` | `same` | 0 | covered |
| `relay-worker/src/core-base.js` | `tokenOk` | 0 | covered |
| `relay-worker/src/core-base.js` | `readBody` | 0 | GAP |
| `relay-worker/src/core-base.js` | `deviceOf` | 0 | GAP |
| `relay-worker/src/core-base.js` | `addNote` | 0 | GAP |
| `relay-worker/src/core-base.js` | `listKeys` | 0 | GAP |
| `relay-worker/src/core-base.js` | `allNotes` | 0 | GAP |
| `relay-worker/src/core-base.js` | `loopTarget` | 0 | GAP |
| `relay-worker/src/core-base.js` | `signLoopBody` | 0 | covered |
| `relay-worker/src/core-base.js` | `loopRow` | 0 | GAP |
| `relay-worker/src/core-base.js` | `toLoop` | 0 | GAP |
| `relay-worker/src/core-base.js` | `raiseAlert` | 0 | GAP |
| `relay-worker/src/core-base.js` | `buildReport` | 0 | GAP |
| `relay-worker/src/core-base.js` | `sendReport` | 0 | GAP |
| `relay-worker/src/core-base.js` | `hideToken` | 0 | GAP |
| `relay-worker/src/core-base.js` | `askAI` | 0 | GAP |
| `relay-worker/src/core-candles.js` | `candleRun` | 0 | GAP |
| `relay-worker/src/core-keeper.js` | `hostOf` | 0 | GAP |
| `relay-worker/src/core-keeper.js` | `rpc` | 0 | covered |
| `relay-worker/src/core-keeper.js` | `keeperCheck` | 0 | GAP |
| `relay-worker/src/core-keeper.js` | `watchdog` | 0 | covered |
| `relay-worker/src/core-page.js` | `page` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `MIN_EDGE_BPS` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `MAX_TRADE_USD` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `VOTE_WINDOW_MS` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `EXPECTED_CHAIN_ID` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `MAIN_VP` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `CONFIGURED_CHAIN` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `netEdgeBps` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `evaluateIntent` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `formatIntentDecision` | 0 | covered |
| `relay-worker/src/intent-gate.js` | `printIntentDecision` | 0 | covered |
| `relay-worker/src/report.js` | `reportError` | 0 | covered |

## Services

| Service | File | Test | Rule |
| --- | --- | --- | --- |
| MCP/HTTP/chat/UI server | `honeycomb_mcp_server.py`, `honeycomb/httpd.py`, `honeycomb/mcp.py` | `tests/test_honeycomb.py`, `tests/test_mcp_tools.py`, `tests/test_coverage_gaps.py` | R51 covered |
| Cloudflare relay Worker | `relay-worker/src/index.js`, `relay-worker/src/core.js` | 26 node tests in `relay-worker/test/*.test.mjs` | R21 covered |
| systemd user unit | `systemd/honeycomb.service` (Restart=always, RestartSec=3) | conformance check + `tests/test_dockerfile.py` | R43 met |
| Docker image | `Dockerfile`, `docker-compose.yml` | `tests/test_dockerfile.py` | covered |

## Workflows

| Workflow | File | Gate | Status |
| --- | --- | --- | --- |
| verify | `.github/workflows/verify.yml` | python strict tests + rule guards | documented; CI has no runner on this account |
| relay | `.github/workflows/relay.yml` | relay deploy/gate workflow | documented |

## Database schemas

| Schema | File | Test | Status |
| --- | --- | --- | --- |
| Main SQL | `supabase/sql/000_migrations.sql`, `cell_log.sql`, `council_vote.sql`, `council_vote_hash_fix.sql`, `grants_before.sql`, `secrets.sql`, `secrets_seed.sql` | `tests/test_supabase_tools.py`, `tests/test_council.py` | covered |
| Relay SQL | `relay-worker/supabase/sql/devices.sql`, `policy_rules.sql`, `table_labels.sql` | `relay-worker/test/regression.test.mjs`, `docs.test.mjs` | covered |

## App entry points

| Entry point | File | Test | Status |
| --- | --- | --- | --- |
| MCP server main | `honeycomb_mcp_server.py` | `tests/test_heartbeat.py`, `tests/test_coverage_gaps.py` | covered |
| Relay Worker fetch handler | `relay-worker/src/index.js` | `relay-worker/test/*.test.mjs` (26 tests) | covered |
| Relay gate | `relay-worker/scripts/gate.sh`, `skills/check.mjs` | listed in POLICY R7; run by check_all.sh where node exists | covered |
| Conformance check | `scripts/conformance_check.py` | `tests/test_conformance.py` | covered |

## AGENTS.md rules

| Rule | Status | Proof |
| --- | --- | --- |
| R01-R03, R05 handoff | met | `.agents/handoff.mjs`, `.githooks/`, handoff tests |
| R06 R1 | met | `docs/skills/R1-money-safe-coding.md`, `tests/test_rule_r1.py`, `tests/test_secrets.py`, no signing imports |
| R08 R2 | met | `docs/skills/R2-honeycomb-ops.md`, `tests/test_rule_r2.py`, four ledger tables named |
| R21 API routes | met | `relay-worker/contract.json`, `relay-worker/test/docs.test.mjs`, `components.test.mjs` |
| R25 no silent empty catch | met | added `# strict:` reasons to 11 handlers (httpd, envfile, vault, cell_log, harness, server) |
| R26 no secret in tracked files | met | conformance scan + `tests/test_secrets.py` + `tests/test_rule_r1.py` |
| R29 no signing | met | no signing imports; relay test forbids signing text |
| R30 policy and vocabulary | met | `docs/VOCABULARY.md`, `relay-worker/POLICY.md`, `relay-worker/GLOSSARY.md`, `tests/test_policy_vocabulary.py` |
| R34 env canon | met | `tests/test_env_canon.py`, `config/env-names.txt` |
| R43 supervision | met | `systemd/honeycomb.service` Restart=always |
| R45 no tx.origin/selfdestruct | met | conformance scan clean |
| R47 docs linked | met | added `docs/COVERAGE_MAP.md` to `docs/INDEX.md` |
| R51-R55 task requirements | met | this map, vocabulary/policy tests, conformance check, `check_all.sh`, README header |
| R11-R15, R17-R20, R23-R24, R27-R28, R35-R42, R44, R46, R48-R50 | N/A | see conformance output |

## Remaining work

- 116 of 213 exports are not referenced by a test yet (listed as GAP above); relay POLICY R6 is a disclosure rule with no code test (noted gap).
- `relay-worker` eslint needs `npm ci` in `relay-worker/`; check_all.sh runs the 26 node tests and records lint status.
