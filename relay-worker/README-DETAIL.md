# Honeycomb relay details

Detailed rules moved from [README.md](README.md): the daily keeper check fields,
the watchdog and retry timing, and the candle pick and pool metadata rules.

### Daily keeper check detail

The 15:17 UTC run reads Base through `https://base-rpc.publicnode.com` and, if that
fails, `https://mainnet.base.org`. It reads the block number, the logs on
`0xb157626af1afc4438222895540fad665d97c807d` over the last 3000 blocks, the ETH balance
of the operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` and the owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, the operator nonce, the gas price, and
the operator's `LiquidationCall` events on the Aave V3 Pool
`0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` over the last 43200 blocks in 2000-block
chunks. A failed liquidation chunk is skipped and counted in `chunksFailed`, logs
`liquidation chunk failed: blocks X-Y: <reason>`, and the note then says
`scan incomplete: <N> chunks failed` with the last reason. A non-list `eth_getLogs`
answer fails the check. The gas price read is optional; a failure stores
`gasGwei: "unknown"`, logs `keeper gas price read failed: <reason>`, and names the
reason in the note. Each failed RPC host is logged as `RPC host failed: <reason>` and
all failed hosts are kept in the error.

The day record holds `day`, `block`, `logs`, `operatorEth`, `ownerEth`, `nonce`,
`gasGwei`, `liquidations`, `assets`, `chunksFailed`, and `ts`. It lives 90 days. The
ledger counts liquidations and distinct debt assets. It prints no USD value.

When `RESEND_API_KEY` and a valid `REPORT_TO` are set, the run mails a plain text report
through Resend before it writes the note. The `Idempotency-Key` is
`relay-report/<day>/<block>`, or `relay-report/<day>/failed` when the check failed. The
note ends with `, report sent`, `, report duplicate`, `, report http <code>`, or
`, report error`. With either secret missing or invalid, nothing is sent and the note
text is unchanged. A failed send logs `report send failed` with the HTTP status and
detail; a non-JSON Resend error body names `response body was not JSON`. `REPORT_FROM`
is optional; an invalid value falls back to `Honeycomb relay <onboarding@resend.dev>`.

### Watchdog and retry detail

The 5 minute run reads `beat:last`. A heartbeat is stale when it is older than
`BEAT_STALE_MS` (10 minutes). The watchdog dedupe window is one hour, but the
`alert:<key>` mark is stored with a 2 hour TTL. The same 5 minute tick also runs the
keeper pending retries in `src/index.js`: a failed phone push is retried after about
1, 5, 30, and 120 minutes, up to 4 retries (5 attempts total). While `keeper:paused` is
true, the cron does not push. The full retry and pause rules are in
[WEBHOOKS-RELAY.md](../../docs/WEBHOOKS-RELAY.md).

### Candle pick detail

The pool list is not fixed. The Worker makes the same pick as the hunter
(`honeycomb/hunt.py`) from two public sources. Dexscreener search `USDC base` supplies
Base pairs. The Worker keeps a pair with liquidity at or over 100000 and a finite 24
hour price change, keeps the deepest pair per token, and ranks by the 24 hour change.
GeckoTerminal supplies the token pools. The Worker keeps pools where the token is the
base, takes the deepest one, and refuses it when it is not the pair Dexscreener showed,
when its reserve is under 100000, or when its 24 hour volume is under 250000. The top 3
picks are candled.

`pick:last` holds the last good pick for 90 days. If the Dexscreener pick request
fails, the run reuses it and writes `candle pick <hour> reused the pick stored at
<time>: <reason>`. A GeckoTerminal lookup that fails for one candidate is refused as
`source_unavailable`; the run continues with the other candidates. When no pick
passes, the run writes `candle pick <hour> none: <reasons>` and stores no row. A live
pick with fewer pools than the stored pick keeps the fuller stored pick; the stored
pool the live pick missed still gets a row marked `pick: "reused"` and
`pickStoredAt`. The Worker stops at the pool pick; it does not apply the hunter's 24
filled candle hours rule. It writes no row when the pool wrote no `Swap` log; the line
says `no swaps`.

`poolmeta:<pool>` caches token0, token1, decimals, and fee for 90 days. The quote is
the USDC side, whichever token that is; the price is turned over when USDC is token0.
Aerodrome Slipstream emits the same `Swap` event as Uniswap V3. The block range comes
from the chain timestamps near the hour edges. The block rate starts from a 2 second
guess and is corrected from fetched blocks; the run needs a block within 2 seconds of
each edge after at most 4 lookups. Chunks are 6000 blocks, at most 6 chunks per run
(36000 blocks); a wider window is cut and the note says `range cut`. Each candle holds
`pool`, `poolAddress`, `pair`, `fee`, `unit`, `fromBlock`, `toBlock`, `open`, `high`,
`low`, `close`, `volume`, `swaps`, `skipped`, `calls`, `cut`, `hour`, `ts`, `pick`, and
optional `pickStoredAt`. The price is a pool ratio, not an oracle quote. A key that
already has a row is not rewritten.

### Chat and embedding models in the code

- `@cf/meta/llama-3.3-70b-instruct-fp8-fast` - default chat model.
- `@cf/meta/llama-4-scout-17b-16e-instruct` - bigger Meta model, slower.
- `@cf/qwen/qwen2.5-coder-32b-instruct` - Qwen chat model.
- `@cf/baai/bge-base-en-v1.5` - embeddings, used by `/embed`.

`POST /ai` accepts any model id string. It does not check the id against this list.

### Devices

`/note`, `/reply`, `/alert`, and `/heartbeat` read the optional header
`X-Relay-Device: phone-a`. A value outside lowercase letters, digits, and hyphens
becomes `unknown`. A missing header is `unknown` for these four routes. An alert raised
inside a cron (`watchdog`, `keeperCheck`) is stamped `worker`. See [DEVICES.md](DEVICES.md).

## Trading boundary

This Worker records. It never moves money. The arbitrage plan, the three parts it
needs, and the caps a signer must obey live in [TRADING.md](TRADING.md), frozen in the
`trading` row of `contract.json` and checked by `node test/trading.test.mjs`. No
always-on quoter service and no signer exist. A read-only preflight script,
`scripts/quoter-preflight.mjs`, quotes the reviewed Base and Arbitrum routes (and keeps
the legacy Base `cbBTC>cbZEC` default) at `cbBTC`/`WETH`/`USDC` pairs and checks four
frozen caps; it has no key and no send path. Run `node scripts/quoter-preflight.mjs 50
--all` for the full table. `test/quoter-preflight.test.mjs` checks its pass, refuse,
skipped and failed paths in the deploy gate. `src/intent-gate.js` is the pure rule gate
for a passed proposal: it enforces `MIN_EDGE_BPS` 30, `MAX_TRADE_USD` 50, the 15-minute
`VOTE_WINDOW_MS` (900000 ms), the main VP release, and Base chain and checksum checks.
It has no avenue for a send; `test/intent-gate.test.mjs` checks its pass and refuse
paths in the deploy gate. `../scripts/intent-preflight.mjs` reads the newest
`chain_trade_intents` row and its proposal from Supabase with `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY`, GET only, fetches a fresh quote through
`scripts/quoter-preflight.mjs`, loads a main VP release from `MAIN_VP_RELEASE_FILE` or
`MAIN_VP_RELEASE_JSON` through `../scripts/main-vp-release.mjs`, and runs the pure gate.
It prints PASS with all inputs, one REFUSE line with exit 1, or FAILED on a read
failure; `test/intent-preflight.test.mjs` and `test/main-vp-release.test.mjs` check its
fixtures, loader refusals and red proofs in the deploy gate. The current release shape
has no signature or hash field. See `../docs/TRADE-INTENT-EXECUTOR.md`. No key is stored,
and no transaction has been built, signed, or sent. POLICY R12 holds the line.

## Strict mode

`src/index.js`, `src/core.js`, `src/intent-gate.js`, and the tests are ES modules. ES modules always run in
strict mode, so the Worker is strict with no directive at the top. The test proves it: a
module that assigns to an undeclared name must throw a `ReferenceError`.

## Logs and redaction

Core routes log one JSON line per request through the guard in `src/core.js`:
`{route, status, ms, device}`. It holds no token and no message text. A log failure does
not replace the answer. Keeper routes are handled before the core guard, so they log
`keeper_webhook` JSON lines for delivery, retry, store failure, and replay/pause events;
they do not log one line for every request. Keeper logs redact `KEEPER_HMAC_SECRET`,
`KEEPER_TOKEN`, `RELAY_TOKEN`, `RELAY_DEVICE_KEY`, and `NTFY_TOPIC` as `[hidden]`. Resend error detail
hides `RESEND_API_KEY`; AI and embed errors hide `RELAY_TOKEN`. A damaged stored record
is logged with a `console.log` line, not silently dropped; routes add `partial:true`,
`skipped`, and `warnings` to the answer. A failed list or core guard writes
`relay route error: <reason>` with tokens scrubbed. Failure paths also log
`phone push failed`, `report send failed`, `request body rejected`, `alert dedupe record
damaged`, `keeper check failed`, and `request log line failed`.

## Supabase (Chronos)

The Worker holds no Supabase key. It calls `relay-agent` for one thing only, the project
loop below, and only when `RELAY_AGENT_URL`, `RELAY_DEVICE_KEY` and `RELAY_DEVICE_PUB`
are set. It signs those calls as its own approved device; it holds no wallet key. The edge function `relay-agent` and
the SQL files in `supabase/` are separate artifacts. They were not called or applied in
this docs pass. The read-only `../scripts/intent-preflight.mjs` reads the newest intent
and proposal with GET only through `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` and never
writes. See `supabase/README.md` for the edge function.

Status: with `RELAY_AGENT_URL` unset the Worker works from KV alone, and nothing in this
folder needs Supabase to run.
