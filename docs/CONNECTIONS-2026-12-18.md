# Connection map — relay, MCP server, cells and ledger (2026-12-18)

Owner: buffy. Scope: the B08 queue rows `q04-connection-resilience`, `q04a-1`, `q04a-2`, `q04b-1`, `q04b-2`. No money moved. No contract, schema or key changed.

Read time: 2026-12-18T07:50Z UTC (California 2026-12-17 11:50 PM PST). Source: fresh reads of the code on `main` in `honeycomb-mcp-server`, `honeycomb-cells` and `aave-keeper-base`, and the run of their local checks.

## In plain words

Every part talks to the outside through a short list of doors. A closed door must say so. No door returns a quiet zero or an empty list when the call failed. Each door now has a time limit, and the worst quiet failures this pass found now keep the real reason.

## 1. Relay (honeycomb-mcp-server `relay-worker`)

Inbound: 19 method and path routes on the Cloudflare Worker (`src/index.js` and `src/core.js`). They serve notes, alerts, heartbeats, the keeper webhook (HMAC, dedupe, hourly limit, retries, pause and replay), candles, AI helpers and health. Calls with no token get 401 and write nothing.

Outbound calls:

| Door | Where | Who calls it | Limit and loud failure |
| --- | --- | --- | --- |
| `ntfy.sh` phone push | `core.js` `notify` | `POST /note`, `POST /alert` | 10 s timeout; HTTP error or throw is logged and returned as `http <code>` or `error`, never `sent` |
| Resend mail | `core.js` `sendReport` | daily cron `17 15 * * *` | 10 s timeout; HTTP error or throw logged and returned as `http <code>` or `error`, key hidden |
| Base RPC hosts (`base-rpc.publicnode.com`, `mainnet.base.org`) | `core.js` `rpc` | daily keeper check, candle cron | 10 s timeout; each failed host is logged and the next host is tried; all fail throws with every reason |
| Dexscreener and GeckoTerminal | `core.js` `httpJson` | candle cron `7 * * * *` | 10 s timeout; non-2xx or bad JSON throws and is logged as a pick failure |
| Keeper webhook push to `ntfy.sh` | `index.js` `pushKeeperPhone` | keeper webhook retries | failure is logged and kept in the pending list for retry with backoff, not dropped |

The relay writes no Supabase table itself. Its bridge is the `relay-agent` edge function, which takes the shared `RELAY_TOKEN` and writes only `agent_events`, `ai_findings`, `reports`, `heartbeats` and `watchdog_state` through `relay-agent`'s own columns.

## 2. MCP server (honeycomb-mcp-server `honeycomb/`)

Inbound: stdio MCP, `POST /mcp`, `POST /chat`, `GET /sse`, `GET /ui`, `GET /health`, `GET /manifest` (`httpd.py`, `mcp.py`, `router.py`).

Outbound calls:

| Door | Where | Who calls it | Limit and loud failure |
| --- | --- | --- | --- |
| Supabase cell log (`rest/v1/rpc` and table insert) | `cell_log.py` `SupabaseLogBackend` | every `CellLog.log` / `fail` | HTTP or transport error returns `ok:false` and is refused; the refusal now keeps the backend error type and text instead of a bare `write_failed` |
| Supabase memory and heartbeat | `memory.py`, `heartbeat.py` | memory tools and boot heartbeat | configured check names missing env; HTTP or transport error returns an error code and is raised by the caller |
| Supabase vault read (`cell_secret_get`) | `secrets.py` | secret reads | errors return explicit codes; no value is logged |
| dRPC read-only API | `drpc.py` | dRPC tools | timeout set; HTTP or URL error is raised |
| Local SQLite vault | `vault.py` | chat history and memory | a checkpoint error while closing is ignored by design; the close still runs |
| Git pull | `updater.py` | `update` route | timeout and exit code are returned, never hidden |

## 3. Cells (honeycomb-cells `honeycomb/`)

Inbound: the cell scan loops and the FastAPI-style local app. The cells read Base and public data, vote, write their rows and stop.

Outbound calls:

| Door | Where | Who calls it | Limit and loud failure |
| --- | --- | --- | --- |
| Public RPC and data hosts (Dexscreener, GeckoTerminal, Base RPC) | `pace.py`, `rotate.py`, `candles.py` | scanner and rotation cells | timeout set on each request; retry-after and rate limits handled; a failed source returns `source_failed` or `source_unavailable`, never a zero result |
| Supabase cell log and row writes | `cell_log.py` | cell log writers | HTTP or transport error returns `ok:false`; the refusal now keeps the backend error type and text instead of a bare `write_failed` |
| Supabase council read and vote write | `council.py` | vote path | timeout set; errors return an explicit code or raise |
| Supabase vault read | `secrets.py` | secret reads | errors return explicit codes; no value is logged |

## 4. Ledger (Supabase rows and the writers that call them)

The ledger is Supabase project `cgahfflzotplqsanetbb`: tables such as `fee_ledger`, `completed_stages`, `queue_rows`, `agent_events`, `reports`, `heartbeats`, `chain_trade_intents`, `council_proposals` and `council_votes`.

Callers:

| Caller | Door | Limit and loud failure |
| --- | --- | --- |
| `aave-keeper-base` fee ledger (`supabase.ts` `postRows` / `writePublicFeeLedger`) and archive upload (`putObject`) | PostgREST `rest/v1/<table>` and Storage `storage/v1/object/...` | 10 s timeout on every write and upload now; transport error is retried with backoff, then returned as `ok:false` with the reason and status 0; the service key is redacted; `writeSendFeeLedger` returns `ok:false` and the keeper logs and alerts FAILED |
| `aave-keeper-base` read (`getRows`) | PostgREST GET | 10 s timeout; non-2xx, transport error or non-array is a failure, never an empty list |
| `aave-keeper-base` bundle submit (`postBundleRelay` / `submitBundle`) | `relay.flashbots.net` and `rpc.titanbuilder.xyz` | 4 s timeout per relay; HTTP, transport or bad JSON throws and is logged as FAILED; the other relay still carries the bundle in the same round |
| `chronos-console` edge functions (`ingest`, `alerts`, `decisions`, `insights`, `release`, `vault`) | Supabase with the service role | signed by an approved device (Ed25519 over timestamp and body, 60 s window); unsigned or bad signature gets 401 and writes nothing; database errors return 422 |
| `honeycomb` repo ledger and dispatch calls | Supabase and Base reads | failed read returns FAILED with the reason; no zero on failure |

## Swallowed errors fixed this pass

| Repo | Place | Before | After | Test that fails if the fix breaks |
| --- | --- | --- | --- | --- |
| `honeycomb-mcp-server` | `honeycomb/cell_log.py` `_write` | any backend exception became `LogRefused("write_failed")` with no reason | refusal detail keeps error type and text, e.g. `RuntimeError: database is locked` | `tests/test_cell_log.py` `TestLoudWriteFailure.test_a_backend_failure_keeps_its_reason_in_the_refusal` |
| `honeycomb-cells` | `honeycomb/cell_log.py` `_write` | any backend exception became `LogRefused("write_failed")` with no reason | same: refusal detail keeps error type and text | `tests/test_cell_log_write.py` |
| `honeycomb-mcp-server` relay | `relay-worker/src/core.js` outbound `fetch` calls (ntfy, Resend, RPC, data hosts) | no timeout; a stalled host could hold the Worker until the platform killed it | `AbortSignal.timeout(10_000)` on every outbound call; failures are logged and exposed in the body | `relay-worker/test/fake-kv.test.mjs` check "a push ... carries a timeout signal" (same check as `POST /alert` push) |
| `aave-keeper-base` | `src/supabase.ts` `postRows`, `putObject` | write and upload had no timeout; a transport throw escaped raw and did not climb the retry ladder | 10 s timeout; transport throw is caught, recorded as `supabase POST failed: ...`, retried with backoff, and returned as `ok:false`; key redacted | `tests/supabase.test.ts` tests "a write carries a timeout signal of 10 seconds or less", "a transport error is retried on the second attempt and then succeeds", "a transport error that never clears is loud, names the reason, and never leaks the key" |
| `aave-keeper-base` | `tests/bundle.test.ts` (timeout relay path) | timeout on one relay was tested alone, not against the second relay | a timed-out Flashbots call is FAILED while Titan accepts the same bundle | `tests/bundle.test.ts` "a timed-out relay does not block the other relay" |

## Checks run

- `aave-keeper-base`: `npm run verify` — see commit record and queue evidence.
- `honeycomb-mcp-server`: relay `sh scripts/gate.sh`, `python3 -m unittest discover -s tests`, `python3 scripts/check_agent_rules.py`, `node scripts/check-rule-tests.mjs` — see commit record and queue evidence.
- `honeycomb-cells`: `python3 -m unittest discover -s tests`, `python3 scripts/check_agent_rules.py`, `node scripts/check-rule-tests.mjs` — see commit record and queue evidence.
