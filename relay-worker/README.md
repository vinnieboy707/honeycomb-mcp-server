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
  `POST /keeper/pause`) and the `/errors` pair (`GET` read, `POST` write), runs keeper pending
  retries on the 5 minute cron, and sends every other request to `src/core.js`.
- `src/core.js` handles the other 14 route method pairs, the core request guard and log
  line, and the three cron jobs. Shared helpers, keeper checks, the candle pipeline,
  and the phone page live in `src/core-base.js`, `src/core-keeper.js`,
  `src/core-candles.js`, and `src/core-page.js`.
- `src/report.js` exports `reportError`, which posts one error row to this relay's own `POST /errors` route with `RELAY_TOKEN` and a hard timeout. Every Worker catch block calls it after its local log line; it returns true only on 201 and prints one loud stderr line on any failure.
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

## Routes (21 method and path pairs, read from the code)

`GET /health` answers without a token. The core write routes need `RELAY_TOKEN` in the
`Authorization: Bearer <token>` header. The core read routes accept `RELAY_TOKEN` in
that header or in `?token=<token>`. The keeper routes need `KEEPER_TOKEN` in
`Authorization: Bearer <token>`, in the `keeper_token` header, or in the `x-keeper-token`
header. `GET /errors` and `POST /errors` need `RELAY_TOKEN` in the `Authorization: Bearer <token>`
header only. A wrong or missing token is `401 {"ok":false,"error":"bad or missing token"}`.

Token split (m256): `/keeper*` routes read `KEEPER_TOKEN`; `/note`, `/reply`, `/alert`,
`/heartbeat`, `/notes`, `/latest`, `/stats`, `/candles`, `/ai`, `/ai/models`, `/embed`,
`/report` and `/errors` read `RELAY_TOKEN`. Source: deployed Worker version `dd2004f1`
environment names (`KEEPER_TOKEN`, `RELAY_TOKEN`, `KEEPER_HMAC_SECRET` only), live
state report; read time: 2026-12-21 15:17 PT.
A known path other than `/health` with the wrong method is
`405 {"ok":false,"error":"method not allowed"}`. An unknown path is
`404 {"ok":false,"error":"not found"}`. `/health` accepts any method and returns
`200 {"ok":true}`. Trailing slashes are removed before the route match.

| Route | Auth | Input | Success answer | Error answers and notes |
| --- | --- | --- | --- | --- |
| `GET /health` | none | none | `200 {ok:true}` | Any method on `/health` returns this answer. |
| `GET /errors` | Bearer `RELAY_TOKEN` header only | `since` ISO timestamp | `200 {ok,since,table,count,errors}`; rows newer than `since`, newest first, from `public.error_log` (fallback `public.cell_log`) | 401 `bad or missing token`; 400 `since must be an ISO timestamp`; 405 wrong method; 500 when `SUPABASE_URL` or a Supabase key is missing; 502 on a failed read. Sends GET only, writes nothing, and never echoes the key. |
| `POST /errors` | Bearer `RELAY_TOKEN` header only | JSON error row with required `project`, `kind`, `severity`, `subject`, `detail`, `source`; optional `status`, `read_at_pt`, `signature`; body cap 16384 bytes | `201 {ok:true,id}`; one row written to `public.error_log` through `SUPABASE_URL` and the Supabase key | 401 `bad or missing token`; 400 naming the missing required field (or the invalid field, or `body must be JSON`); 405 wrong method; 413 `body too large`; 500 when `SUPABASE_URL` or a Supabase key is missing; 502 with the reason on a Supabase failure or a 2xx answer with no row id. Never answers ok when the write did not land; never echoes the token or the key. |
| `GET /` | `RELAY_TOKEN` header or query | `?token=` | HTML page, title `Honeycomb relay` | 401; the page retries every 15 seconds on a load failure. |
| `POST /note` | Bearer `RELAY_TOKEN` header only | JSON `{from,text,project?,key?}`; `from` is `chenzo` or `buffy`; `project` is 2 to 32 of `a-z`, `0-9` and `_`, starting with a letter, default `relay`; `key` is 1 to 128 visible characters; text cut to 4000 characters | `200 {ok,id,from,text,ts,level,device,project,loop}`; `loop` is `queued`, `off`, or `skipped` for a note from buffy | 401, 400 `body must be JSON`, `text must be a string`, `text is empty`, `from must be "chenzo" or "buffy"`, `project must be 2 to 32 of a-z, 0-9 and _, starting with a letter`, or `key must be 1 to 128 visible characters`; 500 JSON on a core crash or KV failure. A bad `project` or `key` stores nothing. See [Project loop](README-PROJECT-LOOP.md). |
| `POST /reply` | Bearer `RELAY_TOKEN` header only | JSON `{text}`; text cut to 4000 characters | Same shape as `/note`, with `from` forced to `buffy`, level `info`, and a copy to the loop as `owner_reply` | Same 401 and 400 answers as `/note`; 500 JSON on a core crash or KV failure. |
| `POST /alert` | Bearer `RELAY_TOKEN` header only | JSON `{text,level?,key?}`; level is `alert`, `warn`, or `info`; default `alert`; text cut to 4000 characters | `200 {ok,deduped,id,ts,level,text,device,pushed,loop}`; `deduped` is `false` or a repeat inside one hour returns `200 {ok:true,deduped:true}` | 401, 400 `text is empty`; 500 JSON on a core crash or KV failure. `pushed` is `sent`, `off`, `http <code>`, or `error`. A stored alert is copied to the loop as `alert`; a deduped one is not. A damaged dedupe mark logs `alert dedupe record damaged` and the answer adds `partial:true`, `skipped`, and `warnings`; a failed phone push logs `phone push failed: HTTP <code>` or `phone push failed: <error>`. |
| `POST /heartbeat` | Bearer `RELAY_TOKEN` header only | JSON `{note?}`; note cut to 200 characters | `200 {ok,ts,note,device,loop}`; stored as `beat:last` for 7 days; copied to the loop as `heartbeat` | 401; 500 JSON on a KV failure. A bad or missing JSON body still stores a heartbeat with an empty note. |
| `GET /notes` | `RELAY_TOKEN` header or query | `since` in epoch milliseconds; default 0 | `200 {ok,messages,notes,next}`; messages newer than `since`, oldest first | 401, 400 `since must be a number`, 500 JSON on a core crash or KV failure. A damaged message logs `damaged message skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `GET /latest` | `RELAY_TOKEN` header or query | none | `200 {ok,messages,notes}`; last 50 messages, oldest first | 401, 500 JSON on a core crash or KV failure. A damaged message logs `damaged message skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
| `GET /stats` | `RELAY_TOKEN` header or query | `days` 1 to 30; default 7 | `200 {ok,days,records,loop:{on,failures}}`; newest first; `days` is the count returned; `loop.on` says whether the project loop is on and `loop.failures` lists failed copies for the same window | 401, 400 `days must be 1 to 30`, 500 JSON on a core crash or KV failure. A damaged day record logs `damaged day record skipped`; a damaged loop failure record logs `damaged loop failure record skipped`; the answer adds `partial:true`, `skipped`, and `warnings`. |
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

## Cron jobs (three, read from `wrangler.toml`)

`[triggers] crons = ["17 15 * * *", "*/5 * * * *", "7 * * * *"]`. The handler reads
`event.cron`, so each string runs its own work. An unknown cron string falls to the
watchdog in `src/core.js`.

| Cron | UTC schedule | Work | Writes | Failure feedback |
| --- | --- | --- | --- | --- |
| `17 15 * * *` | 15:17 every day | Daily read-only keeper check | One `buffy` note in `msg:` and one `day:<YYYY-MM-DD>` record | A failed core call writes a `buffy` note at level `info` naming the step and reason. A failed day record write logs `day record not saved` and adds it to the note. A failed note write logs `keeper note not saved` and adds it to the cron return. A failed gas price read logs and names the reason in the note; failed liquidation chunks log and name the last reason; a non-list log answer fails the check. A failed mail send adds `, report <status>` to the note. Low balances raise `alert`; gas at or under 0.01 gwei raises `info`. |
| `*/5 * * * *` | Every 5 minutes | Core watchdog, then keeper pending retry in `src/index.js` | `alert:` dedupe marks and alert notes only when the heartbeat is missing or older than 10 minutes; updates to `keeper:pending` and `keeper:history` when a retry is due | A heartbeat older than 10 minutes raises `keeper watchdog: last heartbeat N minutes ago`; a missing heartbeat raises `keeper watchdog: no heartbeat yet`; both are level `alert` with one hour dedupe. A damaged heartbeat logs `heartbeat record damaged, treating as no heartbeat` and the alert names the damage. Retry store or push errors write a `keeper_webhook` JSON log line. |
| `7 * * * *` | Minute 7 of every hour | Hourly swap candle run for the last full hour | One `candle:<hour>:<pool>` record per pool, one `msg:` note per pool, `pick:last`, and `poolmeta:<pool>` | A failed read writes `candle <pool> <hour> rpc_failed: <reason>` at level `warn` and stores no row. A failed Dexscreener pick reuses `pick:last` and says `reused pick`; with no stored pick it writes one `rpc_failed` line and no row. A failed GeckoTerminal lookup logs `GeckoTerminal pool lookup failed`, refuses that candidate as `source_unavailable`, and names it in the pick warning; if no pick passes, the run writes one `none` line and no row. A stored-pick write failure logs `pick:last write failed` and adds a warning. A damaged `pick:last`, `poolmeta`, failed fee read, malformed swap log, non-list log answer, or failed candle read logs its reason and appears in the note (`warnings:`, `skipped N`, `store_failed`, `rpc_failed`). |

## More detail

The daily keeper check fields, watchdog and retry timing, and candle pick and pool
metadata rules, model ids, and device rules are in [README-DETAIL.md](README-DETAIL.md).

The project loop rules and setup steps are in
[README-PROJECT-LOOP.md](README-PROJECT-LOOP.md).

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
| `RELAY_TOKEN` | Secret | Core token checks and the `/errors` pair answer 401; AI and Resend error reasons hide it. | Core routes, `GET /errors` and `POST /errors`, and error scrubbing. The project loop copy does not send it. |
| `SUPABASE_URL` | Secret | `GET /errors` and `POST /errors` answer 500. Must be an `https://` address. | `GET /errors` read of `public.error_log` and fallback `public.cell_log`; `POST /errors` write to `public.error_log`. |
| `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_KEY`) | Secret | `GET /errors` and `POST /errors` answer 500. | The `/errors` pair: GET reads `public.error_log` and fallback `public.cell_log`; POST writes one validated row to `public.error_log`. Never in a log or answer; no other route reads it. |
| `RELAY_AGENT_URL` | Optional secret | The project loop is off and nothing is copied. Must be an `https://` address. | Project loop copy. |
| `RELAY_DEVICE_KEY` | Optional secret | The project loop is off. The private half of the Worker's own Ed25519 device `relay-worker`, PKCS8 as one base64 line or the PEM file `scripts/worker-device.mjs` writes. An unreadable key, or one that does not match `RELAY_DEVICE_PUB`, sends nothing and counts `device key unreadable` or `device key mismatch` under `loopfail:<day>`. Never in a file, a log or KV. | Project loop copy: signs each copy as an approved device. |
| `RELAY_DEVICE_PUB` | Optional secret | The project loop is off unless it is base64 (40 to 120 characters). The device's public key, base64 SPKI, as approved in the portal (`public.devices.pubkey`); sent as `x-device-pub`. | Project loop copy. |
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
| `msg:<13-digit ms>-<6 hex>` | Core notes, replies, alerts, keeper notes, candle notes | JSON message `{id,from,text,ts,level,device,project}` | None |
| `alert:<key>` | Core `raiseAlert` dedupe | Epoch milliseconds as text | 7200 seconds (2 hours) |
| `beat:last` | `POST /heartbeat` | JSON `{ts,note,device}` | 604800 seconds (7 days) |
| `day:<YYYY-MM-DD>` | Daily keeper check | JSON day record | 7776000 seconds (90 days) |
| `loopfail:<YYYY-MM-DD>` | Project loop copy on a failed copy | JSON `{day,count,last_why,last_at}` | 2592000 seconds (30 days) |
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
repository; check the Cloudflare plan before high-volume use. The project loop writes to
KV only when a copy fails: one write per failure, none per message.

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

The Worker calls Supabase from the `/errors` pair only. It needs `SUPABASE_URL`
and a Supabase service key in the Worker env. `GET /errors` sends GET only to
`public.error_log` (fallback `public.cell_log`) and writes nothing. `POST /errors`
(m290) validates one error row and sends POST to `/rest/v1/error_log` only,
answering 201 with the row id or 502 with the reason. Both redact the key and the
token from every answer and log. No other route holds a Supabase key. The edge function
`relay-agent` and the SQL files in `supabase/` are separate artifacts. `relay-agent`
accepts only an approved-device Ed25519 signed call (`x-device-pub`, `x-chronos-ts`,
`x-chronos-sig` over `${ts}.${body}`, 60-second window, device status `approved` in
`public.devices`); it no longer reads `RELAY_TOKEN`. The read-only
`../scripts/intent-preflight.mjs` reads the newest intent and proposal with GET only
through `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` and never writes. See
`supabase/README.md` for the edge function.

With `RELAY_AGENT_URL`, `RELAY_DEVICE_KEY` and `RELAY_DEVICE_PUB` set, the Worker also
sends one copy of each owner note, reply, stored alert and heartbeat to `relay-agent`
(see "Project loop"). It signs each copy as its own approved device `relay-worker`
(Ed25519 over `${ts}.${body}`, the same three headers), with no relay token. The device
is made once by `node scripts/worker-device.mjs enroll` and approved by the owner in the
portal. A refused copy (pending, unknown or revoked device, a bad key) is counted under
`loopfail:<day>`, which `/stats` shows, and writes nothing.

## Deploy steps for /errors (m268, m290)

Names only. No value goes in this file, a commit, a log or chat.

| Secret name | Where it goes | What it is for |
| --- | --- | --- |
| `SUPABASE_URL` | Cloudflare Worker secret: `cd relay-worker && npx --yes wrangler@4 secret put SUPABASE_URL` | `/errors` Supabase address (must be https) |
| `SUPABASE_SERVICE_ROLE_KEY` | Cloudflare Worker secret: `cd relay-worker && npx --yes wrangler@4 secret put SUPABASE_SERVICE_ROLE_KEY` | A Supabase service key for the `/errors` pair: GET read and POST write to `public.error_log` only. The route also accepts the aliases `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY` and `SUPABASE_KEY`. |
| `RELAY_TOKEN` | Cloudflare Worker secret: `cd relay-worker && npx --yes wrangler@4 secret put RELAY_TOKEN` | Bearer token for `GET /errors`, `POST /errors` and the core routes. Keep the existing value. |
| `CLOUDFLARE_API_TOKEN` | Project secret: Settings -> Project settings -> Secrets | Runs the deploy command and reads Worker settings. Not a Worker runtime secret. |
| `CLOUDFLARE_ACCOUNT_ID` | Project secret: Settings -> Project settings -> Secrets | Picks the Cloudflare account when the token covers more than one account. Not a Worker runtime secret. |

1. Confirm all five names above are set. The three Worker names live in the Worker env; the two `CLOUDFLARE_*` names live in project Secrets.
2. Run the gate from the repo root: `sh relay-worker/scripts/gate.sh` (must exit 0).
3. Deploy with the one-line command in the next section.
4. Prove live: `GET /errors?since=<ISO>` with no token answers 401, with a wrong token answers 401, and with `RELAY_TOKEN` answers 200 with the row count. `POST /errors` with no token answers 401 once the new build is live. Deploy still waits on Chenzo's secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `RELAY_TOKEN`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are not set in the workspace.

## Secret presence check (m271)

Read time: 2026-12-22 01:38 PST. Source: environment variable names in the m271 workspace (`env | cut -d= -f1`), names only. No value was read or printed. No value goes in this file.

| Name the relay needs | Where it goes | Set in the m271 workspace env | Exact spelling found |
| --- | --- | --- | --- |
| `RELAY_TOKEN` | Cloudflare Worker secret | no | none |
| `SUPABASE_URL` | Cloudflare Worker secret | no | none |
| `SUPABASE_SERVICE_ROLE_KEY` (aliases `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_KEY`) | Cloudflare Worker secret | no | none |
| `CLOUDFLARE_API_TOKEN` (alias `CLOUDFLARE_TOKEN`) | Project secret: Settings -> Project settings -> Secrets | no | none |
| `CLOUDFLARE_ACCOUNT_ID` (aliases `CLOUDFLARE_ACC_ID`, `CF_ACCOUNT_ID`) | Project secret: Settings -> Project settings -> Secrets | no | none |
| `KEEPER_TOKEN` | Cloudflare Worker secret | no | none |
| `KEEPER_WEBHOOK_URL` (aave keeper sender) | aave keeper env | no | none |
| `KEEPER_WEBHOOK_TOKEN` (aave keeper sender) | aave keeper env | no | none |

None of these names was present in the workspace env. The other names present were `GITHUB_TOKEN` and chain RPC names. No alias code change was made: no alternate spelling was found. Deploy did not run because the names above were absent. The Worker secret list was not read: no Cloudflare token was present.

## Local guard proof (m280)

`relay-worker/test/errors-route-guard.test.mjs` runs the Worker from source with the
repo's own harness and three dummy env strings, never a real secret. Run one case at a
time from `relay-worker/`:

| Command | Proves |
| --- | --- |
| `node test/errors-route-guard.test.mjs tokenless` | `GET /errors` with no Authorization header answers 401, never 200. |
| `node test/errors-route-guard.test.mjs wrong-token` | `GET /errors` with a wrong bearer token answers 401, never 200. |
| `node test/errors-route-guard.test.mjs upstream` | The correct dummy bearer token leaves the Worker for the dummy `SUPABASE_URL` and answers 200 `ok:true` or the real upstream error (502 `ok:false`, body names the reason). |

No deploy ran in m280. The live Worker still answers 404 on `/errors`; the one
remaining step is Chenzo setting the project and Worker secret names and deploying.

## Write door POST /errors (m290)

`POST /errors` is on main in `relay-worker/src/index.js`. It uses the same
`RELAY_TOKEN` bearer guard as `GET /errors`, validates the six required fields
(`project`, `kind`, `severity`, `subject`, `detail`, `source`) and answers 400 with
the missing field name, caps the body at 16384 bytes (413 over the cap), and writes
one row to `public.error_log` through the existing Supabase client. It answers
`201 {ok:true,id}` with the row id, or `502` with the reason if Supabase fails or
returns no row id. No deploy ran in m290 and no live Supabase write was made. Deploy
still waits on Chenzo's secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`RELAY_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`); the live Worker still
answers 404 on `/errors`. See `test/errors-write.test.mjs` and `docs/DEPLOY.md`.

## Write door guard (m302)

`test/errors-write-guard.test.mjs` runs offline with dummy env strings and a fetch
stub. It proves that `POST /errors` with no Authorization or token header, or with a
wrong bearer token, answers 401 and writes nothing. It also proves that a valid token
with a missing body or invalid JSON answers a loud 400 naming JSON, never 200 or 500,
and writes nothing. It is wired into `gate.sh` and the relay CI workflow.

## Failed-write guard (m304)

`test/errors-write-fail.test.mjs` runs offline with dummy env strings and a fetch
stub. It proves that `POST /errors` with the right token and a valid body answers a
loud 5xx that names the write failure when the Supabase insert fails, both for a
non-2xx answer (`http 500: ...`) and for a thrown network error (`unreachable: ...`).
It never answers 200, never reports ok, carries no row id, and redacts the service
key. It is wired into `gate.sh` and the relay CI workflow.

## Step-name and silent-write guard (m297)

`test/errors-step-name-guard.test.mjs` runs offline with dummy env strings and a
fetch stub. It proves that every `/errors` 5xx answer names the failing step in its
error text: `http <status>: ...`, `unreachable: ...`, `response is not JSON`,
`response has no row id`, `response is not an array`, or the missing env name. It
also proves that no Supabase write that fails silently (a 2xx with an empty body, an
empty array, a row without an id, or a body that is not JSON) answers 200, and that
the route never reports ok when the write did not land. It is wired into `gate.sh`
and the relay CI workflow.

## Error reporting (m292)

`src/report.js` exports `reportError(err, context)`. Every Worker catch block calls
it after the local log line. It sends one row to the relay's own `POST /errors`
route with the `RELAY_TOKEN` bearer and a hard 2000 ms timeout, and returns true
only when the route answers 201. On any failure it prints one loud line to stderr
naming the reason and the route and returns false. The reporting goes live only
after the deploy; until then the rows stay local in the log. See `docs/DEPLOY.md`.

## Error path (m289)

Trace: nothing in `honeycomb-mcp-server` writes `public.error_log`. The relay
`GET /errors` route (`src/index.js` `relayTokenOk`, `readErrorTable`, `errorsRead`,
`errorsRoute`) was read-only before m290, and the `relay-agent` function (`supabase/functions/relay-agent/index.ts`
`TABLES`) has no `error_log` allowlist row. The Python writer in `honeycomb/cell_log.py`
(`SupabaseLogBackend.write`, `CellLog.log`, `CellLog.fail`) writes `public.cell_log` through
the `cell_log_write` RPC, not `error_log`, and `client_from_env` falls back to a local
SQLite file when `SUPABASE_URL` and `SUPABASE_ANON_KEY` are missing. The one real
`error_log` client is `writeError` in aave-keeper-base `src/error-log.mjs`; no production
call site calls it. The exact reason a live error does not land is a missing call site.
`test/error-path.test.mjs` sends one fake error through that real client (vendored verbatim
in `test/helpers/error-log.mjs`) to a fake Supabase fetch and asserts the row body carries
`project`, `kind`, `severity`, `subject`, `detail` and `source`, and that a failed write
answers `FAILED`, never `ok:true`.

## Lint (m285)

`package.json` pins `eslint` 10.17.0 and `@eslint/js` 10.0.1 with `package-lock.json`.
ESLint fits because the Worker is plain ESM JavaScript with no build step. Run
`npm ci` once in `relay-worker/`, then `npm run lint` (or `sh scripts/gate.sh`, which
runs it as step 2 and in CI). Any error exits non-zero; there is no warning mode.
`eslint.config.js` turns off `no-useless-assignment` and `preserve-caught-error` with
the reason in a comment; `no-control-regex` is disabled on one line in
`src/core-base.js` because the display-name regex strips control characters on purpose.

## Deploy (run from the repo root, one line each)

Run the gate first. A red check means no deploy (see [POLICY.md](POLICY.md)). One
command runs the syntax pass, ESLint, the local all-route proof and twenty-seven checks in order and stops at the first red. The local all-route proof is `sh relay-worker/scripts/prove-all-routes.sh`; `deploy-and-prove.sh` runs it before the deploy, and a failed proof exits 1 with no deploy.
ESLint is pinned to an exact version in `package.json`; install it once with
`cd relay-worker && npm ci` before the gate (ESLint is the only dependency, and the
tests themselves need no package).

```
sh relay-worker/scripts/gate.sh
```

Or, inside `relay-worker/`, `sh scripts/gate.sh`. The checks by hand include:

```
node test/fake-kv.test.mjs
node test/keeper.test.mjs
node test/relay-agent.test.mjs
node test/relay-loop.test.mjs
node test/regression.test.mjs
node test/components.test.mjs
node test/trading.test.mjs
node test/docs.test.mjs
node test/rollback-doc.test.mjs
node test/executive-override-doc.test.mjs
node test/errors-route.test.mjs
node test/errors-route-guard.test.mjs
node test/error-path.test.mjs
node test/token-split.test.mjs
node test/quoter-preflight.test.mjs
node test/intent-gate.test.mjs
node skills/check.mjs
node test/intent-preflight.test.mjs
node test/main-vp-release.test.mjs
```

`test/relay-agent.test.mjs` needs Node 22.13 or newer: it loads the real TypeScript of
the function with `module.stripTypeScriptTypes`.

The lint step and nineteen gate checks run in GitHub Actions on every push
that touches `relay-worker/`, on pull requests, and once a day at 15:20 UTC
(`.github/workflows/relay.yml`). That workflow is a signal, not a stop. The Cloudflare
deploy is manual.

Then deploy with your token in the environment. Never put the token in a file, a commit,
or chat. The placeholder `<token>` is not a real value:

```
cd relay-worker && CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay
```

One command proves all routes, deploys, and proves `GET /errors` live:
`sh relay-worker/scripts/deploy-and-prove.sh` (see [docs/DEPLOY.md](../../docs/DEPLOY.md) for
the single-line command and `--dry-run`). Two guard tests run the script against a local
stub with no deploy and no network: `test/deploy-live-proof-guard.test.mjs` and
`test/deploy-preflight-guard.test.mjs`. The stub names `RELAY_TEST_DEPLOY=1` and
`RELAY_PROVE_ALL_ROUTES` are for tests only; unset in production, behaviour is unchanged.

Before a deploy, `sh relay-worker/scripts/deploy-preflight.sh` reads
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `RELAY_TOKEN`, `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` by name only and prints `SET` or `MISSING` for each. It
never prints a value, not even a shortened or masked one. When `CLOUDFLARE_API_TOKEN`
is set it runs `wrangler deploy --dry-run` and reports the exit code and last lines;
the dry run uploads nothing. When any name is missing it exits 1 and the FAIL line
names the first missing variable. `test/deploy-secret-preflight-guard.test.mjs`
proves it offline with dummy env strings and a stub wrangler
(`RELAY_PREFLIGHT_WRANGLER`, tests only).

If wrangler asks for an account, set `CLOUDFLARE_ACCOUNT_ID` in the shell too. The KV
id is in `wrangler.toml`. Secrets are not in the repo; set them once with wrangler
(`npx wrangler secret put <NAME>`) and a deploy keeps them.

After deploy, run `sh scripts/prove-live.sh`. It requires `/health` 200 and
`/keeper/history` 401 without a token. A 404 on `/keeper/history` means the older build
is still live. An authenticated smoke test is still needed for HMAC, dedupe, push, mail,
history, replay, and pause.

## Environment variable name canon (m338)

`config/env-names.txt` is the one canonical list of every environment variable
name read anywhere in this repository: code, tests, workflows, `wrangler.toml`,
Dockerfile, docker-compose.yml, systemd units, SQL seed files, manifests, docs,
CHANGELOG, handoff records and archives. It holds names only, never a value.
`tests/test_env_canon.py` fails when any scanned file reads a name that is not
on the list, when a listed name is no longer read, or when this block or the
block in `docs/DEPLOY.md` disagrees with `config/env-names.txt`. The Worker bindings
`RELAY` and `AI` are not environment names; they live in `relay-worker/wrangler.toml`.
`HONEYCOMB_TOKEN_<CELL>` is the one family: one token per cell, built as
`HONEYCOMB_TOKEN_` plus the normalized cell name (for example
`HONEYCOMB_TOKEN_CELL_BASE_EXEC`).

<!-- env-name-canon:start -->
```
AIRTABLE_API_KEY
ARB_MAX_GAS_PRICE_WEI
ARB_MIN_PROFIT_WEI
ARB_RPC_URL
BRAVE_API_KEY
BROWSERBASE_API_KEY
BROWSERBASE_PROJECT_ID
CF_ACCOUNT_ID
CHRONOS_DEVICE_KEY
CHRONOS_RELEASE_BASE
CLAUDE_PROJECT_DIR
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_ACC_ID
CLOUDFLARE_API_TOKEN
CLOUDFLARE_TOKEN
DRPC_KEYS_TOKEN
DRPC_NODECORE_OWNER_ID
DRPC_NODECORE_TOKEN
DRPC_STATISTICS_TOKEN
E2B_API_KEY
EXA_API_KEY
FAKE_CERT
FAKE_KEY
FAKE_PORT
FIGMA_API_KEY
FIRECRAWL_API_KEY
GDRIVE_CREDENTIALS_PATH
GITHUB_OWNER
GITHUB_PERSONAL_ACCESS_TOKEN
GITHUB_REPO
GITHUB_TOKEN
GITLAB_PERSONAL_ACCESS_TOKEN
GIT_AUTHOR_EMAIL
GIT_AUTHOR_NAME
GIT_COMMITTER_EMAIL
GIT_COMMITTER_NAME
GIT_DIR
GIT_INDEX_FILE
GIT_TERMINAL_PROMPT
GOOGLE_MAPS_API_KEY
GRAFANA_API_KEY
GRAFANA_URL
HANDOFF_AGENT
HANDOFF_DEVICE
HANDOFF_ROOT
HOME
HONEYCOMB_BRANCH
HONEYCOMB_CELL_LOG_DB
HONEYCOMB_COUNCIL_CELLS
HONEYCOMB_DIR
HONEYCOMB_ENV_FILE
HONEYCOMB_HOST
HONEYCOMB_PORT
HONEYCOMB_RATE_LIMIT
HONEYCOMB_RATE_WINDOW
HONEYCOMB_REPO
HONEYCOMB_SECRETS_MASTER_KEY
HONEYCOMB_SECRET_AUDIT_DB
HONEYCOMB_TOKEN_<CELL>
HONEYCOMB_URL
HONEYCOMB_VAULT
KEEPER_DRY_RUN
KEEPER_HMAC_SECRET
KEEPER_MAX_GAS_PRICE_WEI
KEEPER_MIN_PROFIT_WEI
KEEPER_TOKEN
KEEPER_WEBHOOK_TOKEN
KEEPER_WEBHOOK_URL
LOGNAME
MAIN_VP_RELEASE_FILE
MAIN_VP_RELEASE_JSON
NEON_API_KEY
NEXT_PUBLIC_SUPABASE_URL
NODE_TEST_CONTEXT
NOTION_API_KEY
NTFY_TOPIC
PATH
PIP_DISABLE_PIP_VERSION_CHECK
PIP_NO_CACHE_DIR
POSTGRES_URL
PYTHONDONTWRITEBYTECODE
PYTHONIOENCODING
PYTHONUNBUFFERED
RELAY_AGENT_URL
RELAY_DEVICE_KEY
RELAY_DEVICE_PUB
RELAY_PREFLIGHT_WRANGLER
RELAY_PROVE_ALL_ROUTES
RELAY_TEST_DEPLOY
RELAY_TOKEN
RELAY_URL
RELAY_WORKER_DEVICE_KEY
REPORT_FROM
REPORT_TO
RESEND_API_KEY
SENTRY_ACCESS_TOKEN
SERVICE_ROLE_KEY
SLACK_BOT_TOKEN
SLACK_TEAM_ID
SOL_COMPUTE_UNIT_PRICE
SOL_MIN_LAMPORTS
SSL_CERT_FILE
STRIPE_SECRET_KEY
STUB_ARGS_FILE
SUPABASE_ACCESS_TOKEN
SUPABASE_ANON_KEY
SUPABASE_KEY
SUPABASE_PROJECT_REF
SUPABASE_SECRET_KEY
SUPABASE_SERVICE_KEY
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_URL
TMPDIR
USER
```
<!-- env-name-canon:end -->
