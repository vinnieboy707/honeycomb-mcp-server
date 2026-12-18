# Honeycomb relay (Cloudflare Worker)

A small mailbox and alert relay on Cloudflare Workers. It serves the phone page, stores
messages in KV, sends optional phone alerts through ntfy, sends optional daily mail
through Resend, reads Base chain data on a schedule, and exposes keeper webhook routes.
It does not sign or send transactions. It is not an autonomous agent.

See [GLOSSARY.md](GLOSSARY.md) for the words used here, [POLICY.md](POLICY.md) for
the rules and checks, [WEBHOOKS-RELAY.md](../../docs/WEBHOOKS-RELAY.md) for the keeper
webhook detail, and [RELAY-LIVE-VS-MAIN.md](../../docs/RELAY-LIVE-VS-MAIN.md) for
the latest live route check.

## Skills (read one before you change that area)

[skills/README.md](skills/README.md) holds six working rules, one per area: the candle
pipeline, the Worker runtime, chain reads, the deploy and cron work, the rule layer, and
the test harness. Read the one that matches the area before you edit it.
`node skills/check.mjs` checks the folder. It is the tenth check in the deploy gate.

## Source layout

- `src/index.js` is the module entry point. It handles the five keeper route method
  pairs (`GET /keeper`, `POST /keeper`, `GET /keeper/history`, `POST /keeper/replay`,
  `POST /keeper/pause`), runs keeper pending retries on the 5 minute cron, and sends
  every other request to `src/core.js`.
- `src/core.js` handles the other 14 route method pairs, the core request guard and log
  line, and the three cron jobs.
- `src/intent-gate.js` is the pure trade-intent rule gate. It has no network, key,
  signer or send path and is not wired to a route. See `../docs/TRADE-INTENT-EXECUTOR.md`.
- `../scripts/intent-preflight.mjs` reads the newest intent row and its council proposal
  from Supabase with GET only, fetches a fresh quote through `scripts/quoter-preflight.mjs`,
  loads the main VP release through `../scripts/main-vp-release.mjs`, and runs the pure
  gate. It has no write, key, signer or send path.
- `../scripts/main-vp-release.mjs` is the read-only main VP release loader. It reads a
  JSON file (`MAIN_VP_RELEASE_FILE`) or an env JSON record (`MAIN_VP_RELEASE_JSON`),
  checks the issuer, chain, route and expiry, and returns only the three gate fields
  `{proposalId,issuedBy,expiresAt}`. It has no key, signer, send or Supabase write.
- `wrangler.toml` holds the bindings and the three cron strings.
- `contract.json` holds frozen facts for the contract and trading checks.

## Routes (19 method and path pairs, read from the code)

`GET /health` answers without a token. The core write routes need `RELAY_TOKEN` in the
`Authorization: Bearer <token>` header. The core read routes accept `RELAY_TOKEN` in
that header or in `?token=<token>`. The keeper routes need `KEEPER_TOKEN` in
`Authorization: Bearer <token>`, in the `keeper_token` header, or in the `x-keeper-token`
header. A wrong or missing token is `401 {"ok":false,"error":"bad or missing token"}`.
A known path other than `/health` with the wrong method is
`405 {"ok":false,"error":"method not allowed"}`. An unknown path is
`404 {"ok":false,"error":"not found"}`. `/health` accepts any method and returns
`200 {"ok":true}`. Trailing slashes are removed before the route match.

| Route | Auth | Input | Success answer | Error answers and notes |
| --- | --- | --- | --- | --- |
| `GET /health` | none | none | `200 {ok:true}` | Any method on `/health` returns this answer. |
| `GET /` | `RELAY_TOKEN` header or query | `?token=` | HTML page, title `Honeycomb relay` | 401; the page retries every 15 seconds on a load failure. |
| `POST /note` | Bearer `RELAY_TOKEN` header only | JSON `{from,text}`; `from` is `chenzo` or `buffy`; text cut to 4000 characters | `200 {ok,id,from,text,ts,level,device}` | 401, 400 `body must be JSON`, `text must be a string`, `text is empty`, or `from must be "chenzo" or "buffy"`; 500 JSON on a core crash or KV failure. |
| `POST /reply` | Bearer `RELAY_TOKEN` header only | JSON `{text}`; text cut to 4000 characters | Same shape as `/note`, with `from` forced to `buffy` and level `info` | Same 401 and 400 answers as `/note`; 500 JSON on a core crash or KV failure. |
| `POST /alert` | Bearer `RELAY_TOKEN` header only | JSON `{text,level?,key?}`; level is `alert`, `warn`, or `info`; default `alert`; text cut to 4000 characters | `200 {ok,deduped,id,ts,level,text,device,pushed}`; `deduped` is `false` or a repeat inside one hour returns `200 {ok:true,deduped:true}` | 401, 400 `text is empty`; 500 JSON on a core crash or KV failure. `pushed` is `sent`, `off`, `http <code>`, or `error`. A damaged dedupe mark logs `alert dedupe record damaged` and the answer adds `partial:true`, `skipped`, and `warnings`; a failed phone push logs `phone push failed: HTTP <code>` or `phone push failed: <error>`. |
| `POST /heartbeat` | Bearer `RELAY_TOKEN` header only | JSON `{note?}`; note cut to 200 characters | `200 {ok,ts,note,device}`; stored as `beat:last` for 7 days | 401; 500 JSON on a KV failure. A bad or missing JSON body still stores a heartbeat with an empty note. |
| `GET /notes` | `RELAY_TOKEN` header or query | `since` in epoch milliseconds; default 0 | `200 {ok,messages,notes,next}`; messages newer than `since`, oldest first | 401, 400 `since must be a number`, 500 JSON on a core crash or KV failure. A damaged message logs `damaged message skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `GET /latest` | `RELAY_TOKEN` header or query | none | `200 {ok,messages,notes}`; last 50 messages, oldest first | 401, 500 JSON on a core crash or KV failure. A damaged message logs `damaged message skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `GET /stats` | `RELAY_TOKEN` header or query | `days` 1 to 30; default 7 | `200 {ok,days,records}`; newest first; `days` is the count returned | 401, 400 `days must be 1 to 30`, 500 JSON on a core crash or KV failure. A damaged day record logs `damaged day record skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `POST /report` | Bearer `RELAY_TOKEN` header only | none; sends the newest `day:` record | `200 {ok:true,sent:"sent",day}` | 401, 404 before the first day record, 500 `the newest day record is empty or damaged`, 503 `sent:"off"` when `RESEND_API_KEY` or `REPORT_TO` is not valid, 502 with `sent` and Resend detail when the send fails. Writes no KV key. A missing or damaged newest record logs `newest day record missing` or `newest day record damaged`; a failed send logs `report send failed`; a non-JSON error body names `response body was not JSON`. |
| `GET /candles` | `RELAY_TOKEN` header or query | `pool`, `from`, `to`; `pool` matches `pool` or `poolAddress` in any case; `from` and `to` are hour text such as `2026-12-12T07:00:00Z` | `200 {ok,count,candles}`; oldest first | 401, 400 with the hour shape for a bad `from` or `to`, 500 JSON on a core crash or KV failure. A damaged row logs `damaged candle row skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `GET /ai/models` | `RELAY_TOKEN` header or query | none | `200 {ok,default,models}` with four model entries | 401, 500 JSON on a core crash. |
| `POST /ai` | Bearer `RELAY_TOKEN` header only | JSON `{prompt,model?,system?}`; prompt cut to 8000 characters; default model is the first chat model below; answer limit 1200 tokens | `200 {ok,model,text}` | 400 `prompt is empty`, 502 `AI call failed: <reason>` or `The AI binding is missing. Check wrangler.toml.`; `RELAY_TOKEN` is hidden in the reason. |
| `POST /embed` | Bearer `RELAY_TOKEN` header only | JSON `{text}` or `{texts:[...]}`; at most 20 texts; each cut to 4000 characters | `200 {ok,model,width,count,vectors}` | 400 for an empty or oversized call, 502 `embedding call failed: <reason>` or `The AI binding is missing. Check wrangler.toml.`; `RELAY_TOKEN` is hidden in the reason. |
| `GET /keeper` | `KEEPER_TOKEN` header or Bearer | none | `200 {ok:true}` | 401; 405 for any other method. |
| `POST /keeper` | `KEEPER_TOKEN` header or Bearer; optional HMAC signature | JSON `{event,text,key?}`; see [WEBHOOKS-RELAY.md](../../docs/WEBHOOKS-RELAY.md) | `200` with accept, dedupe, or held answers; see the webhook document | 400, 401, 405, 429 after 60 accepted events in an hour, 503 on a store, signature-work, or phone push failure; see the webhook document. A damaged pause flag, dedupe mark, or rate counter answers 503 and logs `store_damaged`; a failed push is logged. |
| `GET /keeper/history` | `KEEPER_TOKEN` header or Bearer | none | `200 {ok:true,count,history}` newest first; at most 100 rows | 401, 405, 503 on a store read failure, including a damaged or non-list stored value; logs `store_damaged` then `store_failed`. |
| `POST /keeper/replay` | `KEEPER_TOKEN` header or Bearer | JSON `{key}` or `{id}`; `historyId` and `history_id` are also read as an id | `200` with `ok:true`, `replayed:true`, `id`, `event`, `key`, `originalKey`, `pushed`, `status`, `ts` | 400, 401, 404, 405, 503; see the webhook document. A damaged stored history or pending value answers 503 and logs `store_damaged`. Replay does not check the pause flag, dedupe, or flood limit. |
| `POST /keeper/pause` | `KEEPER_TOKEN` header or Bearer | JSON `{"paused":true}` or `{"paused":false}` | `200 {ok:true,paused,resumed,failed,damaged,ts}` | 400, 401, 405, 503. Resume pushes held events in arrival order and returns 503 if any held push fails or a held item is damaged (`damaged` in the answer); logs `resume_damaged`. |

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

## Cron jobs (three, read from `wrangler.toml`)

`[triggers] crons = ["17 15 * * *", "*/5 * * * *", "7 * * * *"]`. The handler reads
`event.cron`, so each string runs its own work. An unknown cron string falls to the
watchdog in `src/core.js`.

| Cron | UTC schedule | Work | Writes | Failure feedback |
| --- | --- | --- | --- | --- |
| `17 15 * * *` | 15:17 every day | Daily read-only keeper check | One `buffy` note in `msg:` and one `day:<YYYY-MM-DD>` record | A failed core call writes a `buffy` note at level `info` naming the step and reason. A failed day record write logs `day record not saved` and adds it to the note. A failed note write logs `keeper note not saved` and adds it to the cron return. A failed gas price read logs and names the reason in the note; failed liquidation chunks log and name the last reason; a non-list log answer fails the check. A failed mail send adds `, report <status>` to the note. Low balances raise `alert`; gas at or under 0.01 gwei raises `info`. |
| `*/5 * * * *` | Every 5 minutes | Core watchdog, then keeper pending retry in `src/index.js` | `alert:` dedupe marks and alert notes only when the heartbeat is missing or older than 10 minutes; updates to `keeper:pending` and `keeper:history` when a retry is due | A heartbeat older than 10 minutes raises `keeper watchdog: last heartbeat N minutes ago`; a missing heartbeat raises `keeper watchdog: no heartbeat yet`; both are level `alert` with one hour dedupe. A damaged heartbeat logs `heartbeat record damaged, treating as no heartbeat` and the alert names the damage. Retry store or push errors write a `keeper_webhook` JSON log line. |
| `7 * * * *` | Minute 7 of every hour | Hourly swap candle run for the last full hour | One `candle:<hour>:<pool>` record per pool, one `msg:` note per pool, `pick:last`, and `poolmeta:<pool>` | A failed read writes `candle <pool> <hour> rpc_failed: <reason>` at level `warn` and stores no row. A failed Dexscreener pick reuses `pick:last` and says `reused pick`; with no stored pick it writes one `rpc_failed` line and no row. A failed GeckoTerminal lookup logs `GeckoTerminal pool lookup failed`, refuses that candidate as `source_unavailable`, and names it in the pick warning; if no pick passes, the run writes one `none` line and no row. A stored-pick write failure logs `pick:last write failed` and adds a warning. A damaged `pick:last`, `poolmeta`, failed fee read, malformed swap log, non-list log answer, or failed candle read logs its reason and appears in the note (`warnings:`, `skipped N`, `store_failed`, `rpc_failed`). |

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

## Configuration (every value used by this Worker)

### `wrangler.toml`

| Setting | Value | Meaning |
| --- | --- | --- |
| `name` | `honeycomb-relay` | Cloudflare Worker name. |
| `main` | `src/index.js` | Entry module. |
| `compatibility_date` | `2025-01-01` | Workers compatibility date. |
| `workers_dev` | `true` | The workers.dev address is enabled. |
| KV binding | `RELAY` = `2974d33f0a2046e7b26d4fc2d3991939` | One KV namespace holds every key in the table below. |
| AI binding | `AI` | Workers AI binding; no API key is stored. |
| `crons` | `17 15 * * *`, `*/5 * * * *`, `7 * * * *` | The three cron strings above. |

### Worker environment and secrets

Secrets are set in Cloudflare and are not stored in this repo. A missing secret changes
the answer; it never appears in a log or response.

| Name | Kind | If missing or invalid | Used by |
| --- | --- | --- | --- |
| `RELAY_TOKEN` | Secret | Core token checks answer 401; AI and Resend error reasons hide it. | Core routes and error scrubbing. |
| `KEEPER_TOKEN` | Secret | Keeper routes answer 401. | `GET`, `POST` `/keeper`, history, replay, pause. |
| `KEEPER_HMAC_SECRET` | Optional secret | `POST /keeper` accepts requests without a signature. When set, `X-Keeper-Signature: sha256=<hex>` over the raw body is required. | `POST /keeper`. |
| `NTFY_TOPIC` | Optional secret | Phone push returns `pushed: "off"`. Must match `^[A-Za-z0-9_-]{4,64}$`. | Core alerts and `POST /keeper`. |
| `RESEND_API_KEY` | Optional secret | Daily mail and `POST /report` return `sent: "off"`. | Daily report and `POST /report`. |
| `REPORT_TO` | Optional secret | Mail is off unless this is a valid address of at most 254 characters. | Daily report and `POST /report`. |
| `REPORT_FROM` | Optional secret | Falls back to `Honeycomb relay <onboarding@resend.dev>`. Must be a valid address or `Name <address>` of at most 120 characters. | Daily report and `POST /report`. |
| `CLOUDFLARE_API_TOKEN` | Deploy only | Deploy cannot run. This is not a Worker runtime secret. | The deploy command below. |

### Limits and fixed values

| Area | Values |
| --- | --- |
| Messages | `MAX_TEXT` 4000 characters; `MAX_LIST` 50; message id is 13-digit epoch milliseconds + `-` + 6 random hex characters. |
| Alerts | `ALERT_DEDUP_MS` 1 hour; `alert:` key TTL 2 hours; `alert:<key>` key value is cut to 80 characters. |
| Heartbeat | `BEAT_STALE_MS` 10 minutes; `beat:last` TTL 7 days; note cut to 200 characters. |
| AI | `MAX_PROMPT` 8000 characters; `MAX_TOKENS` 1200; `MAX_EMBED_TEXTS` 20; `MAX_EMBED_CHARS` 4000 per text. |
| Keeper webhook | Text 400 characters; key 80 characters; dedupe 24 hours; limit 60 events per hour; history 100 rows; retry delays 60 seconds, 5 minutes, 30 minutes, 120 minutes. |
| Daily check | `KEEPER_DEPTH` 3000 blocks; `DAY_BLOCKS` 43200; `CHUNK_BLOCKS` 2000; low balance under 0.0002 ETH on both wallets; low gas at or under 0.01 gwei. |
| Candles | `CANDLE_MAX_POOLS` 3; `CANDLE_CHUNK_BLOCKS` 6000; `CANDLE_MAX_CHUNKS` 6; liquidity floor 100000 USD; 24 hour volume floor 250000 USD; candle, day, pick, and poolmeta TTL 90 days (`7776000` seconds). |

## Storage (every KV key)

KV is the only store. The binding is `RELAY`.

| Key | Written by | Value | TTL |
| --- | --- | --- | --- |
| `msg:<13-digit ms>-<6 hex>` | Core notes, replies, alerts, keeper notes, candle notes | JSON message `{id,from,text,ts,level,device}` | None |
| `alert:<key>` | Core `raiseAlert` dedupe | Epoch milliseconds as text | 7200 seconds (2 hours) |
| `beat:last` | `POST /heartbeat` | JSON `{ts,note,device}` | 604800 seconds (7 days) |
| `day:<YYYY-MM-DD>` | Daily keeper check | JSON day record | 7776000 seconds (90 days) |
| `candle:<YYYY-MM-DDTHH:00:00Z>:<pool address>` | Hourly candle run | JSON candle | 7776000 seconds (90 days) |
| `pick:last` | Hourly candle run | JSON `{at,picks}` | 7776000 seconds (90 days) |
| `poolmeta:<pool address>` | Hourly candle run | JSON token0, token1, decimals0, decimals1, quoteIsToken0, baseDecimals, quoteDecimals, fee | 7776000 seconds (90 days) |
| `keeper:dedupe:<id>` | `POST /keeper` | Epoch milliseconds as text; `id` is the sent key or `sha256:<hex>` of the raw body | 86400 seconds (24 hours) |
| `keeper:rate:<hour>` | `POST /keeper` | Count as text; `hour` is `floor(epoch ms / 3600000)` | 7200 seconds (2 hours) |
| `keeper:pending` | `POST /keeper`, replay, pause, retry cron | JSON array of pending or held deliveries | None; no size cap |
| `keeper:history` | `POST /keeper`, replay, pause, retry cron | JSON array, newest first, at most 100 rows | None |
| `keeper:paused` | `POST /keeper/pause` | JSON `{paused,ts}` | None |

`listKeys` follows KV pagination for up to 200 pages. If a list answer has no keys
array, or the 200 page cap is reached before the list is complete, it logs the reason
and throws: the route answers 500 and never returns an incomplete list as complete.
Messages have no TTL and accumulate. Cloudflare sets KV and request quotas outside this
repository; check the Cloudflare plan before high-volume use.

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

## Supabase (Chronos)

The Worker holds no Supabase key and does not call Supabase. The edge function
`relay-agent` and the SQL files in `supabase/` are separate artifacts. `relay-agent`
accepts only an approved-device Ed25519 signed call (`x-device-pub`, `x-chronos-ts`,
`x-chronos-sig` over `${ts}.${body}`, 60-second window, device status `approved` in
`public.devices`); it no longer reads `RELAY_TOKEN`. The read-only
`../scripts/intent-preflight.mjs` reads the newest intent and proposal with GET only
through `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` and never writes. See
`supabase/README.md` for the edge function.

## Deploy (run from the repo root, one line each)

Run the gate first. A red check means no deploy (see [POLICY.md](POLICY.md)). One
command runs the syntax pass and twelve checks in order and stops at the first red:

```
sh relay-worker/scripts/gate.sh
```

Or, inside `relay-worker/`, `sh scripts/gate.sh`. The twelve checks by hand are:

```
node test/fake-kv.test.mjs
node test/keeper.test.mjs
node test/relay-agent.test.mjs
node test/regression.test.mjs
node test/components.test.mjs
node test/trading.test.mjs
node test/docs.test.mjs
node test/quoter-preflight.test.mjs
node test/intent-gate.test.mjs
node skills/check.mjs
node test/intent-preflight.test.mjs
node test/main-vp-release.test.mjs
```

The twelve gate checks run in GitHub Actions on every push
that touches `relay-worker/`, on pull requests, and once a day at 15:20 UTC
(`.github/workflows/relay.yml`). That workflow is a signal, not a stop. The Cloudflare
deploy is manual.

Then deploy with your token in the environment. Never put the token in a file, a commit,
or chat. The placeholder `<token>` is not a real value:

```
cd relay-worker && CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay
```

If wrangler asks for an account, set `CLOUDFLARE_ACCOUNT_ID` in the shell too. The KV
id is in `wrangler.toml`. Secrets are not in the repo; set them once with wrangler
(`npx wrangler secret put <NAME>`) and a deploy keeps them.

After deploy, run `sh scripts/prove-live.sh`. It requires `/health` 200 and
`/keeper/history` 401 without a token. A 404 on `/keeper/history` means the older build
is still live. An authenticated smoke test is still needed for HMAC, dedupe, push, mail,
history, replay, and pause.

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
`KEEPER_TOKEN`, `RELAY_TOKEN`, and `NTFY_TOPIC` as `[hidden]`. Resend error detail
hides `RESEND_API_KEY`; AI and embed errors hide `RELAY_TOKEN`. A damaged stored record
is logged with a `console.log` line, not silently dropped; routes add `partial:true`,
`skipped`, and `warnings` to the answer. A failed list or core guard writes
`relay route error: <reason>` with tokens scrubbed. Failure paths also log
`phone push failed`, `report send failed`, `request body rejected`, `alert dedupe record
damaged`, `keeper check failed`, and `request log line failed`.
