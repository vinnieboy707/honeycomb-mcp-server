# Honeycomb relay (Cloudflare Worker)

A small message mailbox on the Cloudflare free plan. It is not an AI and it does not
reach vdizzle. Chenzo writes on a phone page, buffy reads from the cloud, both share
one KV namespace.

See [GLOSSARY.md](GLOSSARY.md) for the words used here and [POLICY.md](POLICY.md) for
the rules and the checks that hold them.

## Skills (read one before you change that area)

[skills/README.md](skills/README.md) holds six working rules, one per area: the candle
pipeline, the Worker runtime, chain reads, the deploy and cron work, the rule layer, and
the test harness. Read the one that matches the area before you edit it.
`node skills/check.mjs` checks the folder, and it is the fifth check in the gate.

## Endpoints

- `GET /health` - `{ok:true}`, no token.
- `POST /note` body `{from, text, project?, key?}` - `from` is `chenzo` or `buffy`.
  Text is trimmed and cut to 4000 characters. `project` names the project the note is
  about (2 to 32 of `a-z`, `0-9` and `_`, starting with a letter; default `relay`) and is
  stored on the message. `key` (1 to 128 visible characters) is the idempotency key of
  the copy in the project loop; with none it is `note:<message id>`. A bad `project` or
  `key` is `400` and nothing is stored. The answer adds `project` and `loop` (`queued`,
  `off`, or `skipped` for a note from buffy, which is not copied). See
  [Project loop](#project-loop).
- `POST /reply` body `{text}` - same as `/note`, `from` forced to `buffy`. Copied to the
  loop as `owner_reply`.
- `POST /alert` body `{text, level?, key?}` - a red message. `level` is `alert`
  (default), `warn` or `info`. If you send the same `key` again inside one hour, the
  message is dropped and the answer is `{ok:true, deduped:true}`. One `key` per
  borrower is the way to stop a flood. A stored alert is copied to the loop as `alert`
  (severity `error`, `warn` or `info` for level `alert`, `warn` or `info`); a dropped
  one is not.
- `POST /heartbeat` body `{note?}` - the keeper says it is alive. The 5 minute cron
  reads this. Copied to the loop as `heartbeat`.
- `GET /notes?since=<ms>` - messages newer than `since`, oldest first.
- `GET /latest` - the last 50 messages, oldest first.
- `GET /stats?days=7` - the small ledger, one record per day, newest first. `days`
  is 1 to 30, default 7. Each
  record has the block, the keeper log count, both balances, the nonce, the gas
  price, the liquidation count of this operator, and how many scan chunks failed.
  `loop` says whether the project loop is `on` and lists its `failures` for the same
  days, newest first: `{day, count, last_why, last_at}`.
- `POST /report` - send the daily report of the newest `day:` record now, through
  Resend, to `REPORT_TO`. Bearer token in the header only. `200 {ok:true,sent:"sent",day}`;
  `502` with `sent` and Resend's reason when the send is refused; `503 sent:"off"`
  when `RESEND_API_KEY` or `REPORT_TO` is not set; `404` before the first daily run.
  It writes nothing to KV.
- `GET /candles?pool=&from=&to=` - the hourly swap candles, oldest first. `pool` is
  the pool address, in any case, such as `0xe7030be388b8e247abe0c9fa876673e83fbcbd3c`.
  `from` and `to` are
  hours such as `2026-12-12T07:00:00Z`. A bad token is `401`. A bad `from` or `to`
  is `400` with the shape to send.
- `GET /?token=...` - the phone page, title "Honeycomb relay". It has a note box, an
  "Ask AI" box, red alerts and a title that changes to `(!)` when an alert is there.
- `POST /ai` body `{prompt, model?, system?}` - asks a Workers AI model. Default
  `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Prompt cut to 8000 characters, answer
  cut to 1200 tokens. Answers `{ok:true, model, text}`. A model error is `502` with
  `{ok:false, error}`.
- `POST /embed` body `{text}` or `{texts:[...]}` - `@cf/baai/bge-base-en-v1.5`
  returns `{ok:true, model, width, count, vectors}`. At most 20 texts per call,
  4000 characters each.
- `GET /ai/models` - the model ids this Worker uses, with a one-line note each, and
  `default` set to the model `/ai` picks when you send none.

### Chat models that work here

- `@cf/meta/llama-3.3-70b-instruct-fp8-fast` - default chat model.
- `@cf/meta/llama-4-scout-17b-16e-instruct` - bigger Meta model, slower.
- `@cf/qwen/qwen2.5-coder-32b-instruct` - good at code.
- `@cf/baai/bge-base-en-v1.5` - embeddings, used by `/embed`.

The old id `@cf/meta/llama-3.1-8b-instruct` is retired: Cloudflare deprecated it on
2026-05-30 and a call to it now fails with error 5028. `@cf/openai/gpt-oss-120b`
answers, but it returns a JSON envelope in its text, so it is not the default.

Writes need the token in the `Authorization: Bearer <token>` header. Reads accept the
header or `?token=`.

Every write may also send `X-Relay-Device: phone-a`. The Worker stores that name on the
message as `device`, and on the heartbeat. A name with a space or a symbol becomes
`unknown`. An alert with no name is stamped `worker`. See [DEVICES.md](DEVICES.md).

## Cron jobs

`[triggers] crons = ["17 15 * * *", "*/5 * * * *", "7 * * * *"]`. The scheduled
handler reads `event.cron`, so each run does only its own work.

The 15:17 UTC run reads Base through `https://base-rpc.publicnode.com` and, if that
fails, `https://mainnet.base.org`: the block number, the logs on
`0xb157626af1afc4438222895540fad665d97c807d` over the last 3000 blocks, the ETH
balance of the operator and the owner, the operator nonce, the gas price, and the
operator's `LiquidationCall` events on the Aave V3 Pool
`0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` over about one day. It writes one
`buffy` message and one `day:` record. If a core call fails, it writes a message that
names the call.

When `RESEND_API_KEY` and `REPORT_TO` are Worker secrets, the same run mails the daily
report through Resend before it writes the note, and the note ends with
`, report sent`, `, report duplicate`, `, report http <code>` or `, report error`. A
failed check still mails a report that says it failed. The send carries
`Idempotency-Key: relay-report/<day>/<block>` (`failed` in place of the block when the
check failed), so the same run twice is one mail, a later good run on the same day is
a new mail, and no KV write is spent. With either secret missing, nothing is sent and the note is unchanged.

The 7 minute run (minute 7 of every hour) writes one swap candle per pool for the
last full hour. The pool list is not fixed: the Worker makes the same pick the
hunter (`honeycomb/hunt.py`) makes, from the same two public sources, in the same
order. Dexscreener search `USDC base` gives the Base pairs; the Worker keeps a pair
with liquidity at or over 100000 and a 24 hour price change, keeps the deepest pair
per token, and ranks by the change. GeckoTerminal gives the token's pools; the
Worker keeps the pools where the token is the base and takes the deepest one. It
refuses that pool when it is not the pair Dexscreener showed, or its reserve is
under 100000, or its 24 hour volume is under 250000. The top 3 picks are candled,
so one run stays under 50 subrequests on the free plan.

The pick is kept under `pick:last` with its time. If Dexscreener or GeckoTerminal
fails, the Worker uses that stored pick for the hour and writes one line,
`candle pick <hour> reused the pick stored at <time>: <reason>`. Each row then holds
`pick: "reused"` and `pickStoredAt`, and its line ends `reused pick`. With no stored
pick, the run writes one `rpc_failed` line and no row. The stored pick lives 90 days,
so an outage cannot bring back a pool that is long gone.

A live pick can come back shorter, when one token's lookup fails while the other one
answers. The stored pick is then not replaced: the fuller one stays, and the run
writes one line, `candle pick <hour> live pick has 1 pool, kept the fuller pick
stored at <time> (2 pools)`. The pool the live pick missed still gets its row for
that hour, taken from the stored pick: the row holds `pick: "reused"` and
`pickStoredAt`, and its line ends `reused pick`. So the hour has a row for both
tokens and the series has no hole.

The hunter also needs 24 filled candle hours. The Worker cannot pay that many calls,
so its copy of the rule stops at the pool pick. It reads the last hour and writes
no row when the pool wrote no `Swap` log; the line then says `no swaps`. A pool that
does not answer `token0` is skipped the same way.

token0, token1, decimals and fee are read once per pool and kept 90 days under
`poolmeta:<address>`, so a later run costs 3 chunk calls per pool. The quote is the
USDC side, whichever side that is, and the price is turned over when USDC is token0.
Aerodrome Slipstream emits the same `Swap` event as Uniswap V3.

The block range comes from the time window: the chain timestamp gives the hour, and
a 2 second block step gives the block near each edge. Each row holds open, high,
low, close in USDC per token, the summed USDC volume, the swap count and the number
of calls it took. The price is computed from the pool's own `sqrtPriceX96` and the
two known decimals. It is a pool ratio, not an oracle quote. One line per pool goes
to the mailbox. A failed read writes `candle <pool> <hour> rpc_failed: <reason>` and
stores no row, so there is never a half candle. A run for an hour that already has
a row writes nothing, so a rerun cannot add a second row with other numbers.

Chunks are 6000 blocks, at most 6 per run, so 36000 blocks are read. A wider window
is cut to the newest 6 chunks and the note says `range cut`. The block rate is read
from the chain, not assumed: Base makes about five blocks a second today, so an hour
is about 18000 blocks, three chunks per pool. A run normally costs about 15 calls:
one head block, up to eight block lookups, then the chunks. If no block lands within
2 seconds of an hour edge after four tries, the run writes `rpc_failed` and stores
no row, so a candle never carries the wrong hour.

The 5 minute run reads `beat:last`. If the last heartbeat is older than 10 minutes, or
missing, it writes an `alert` message. It does not repeat the same alert inside an
hour. Send a heartbeat from the keeper every few minutes, with any note you like.

Balance guards: the daily run raises an alert when the operator or the owner is under
0.0002 ETH. It also sends an `info` message when gas is at or under 0.01 gwei. The
thresholds are constants at the top of `src/index.js`.

The ledger counts liquidations and distinct debt assets. It does not price them: a
price needs token decimals and an oracle, so no USD number is invented here.

Nothing in this Worker signs anything, holds a key, or sends a transaction.

## Trading boundary

This Worker records. It never moves money. The arbitrage plan, the three parts it
needs and the caps a signer must obey live in [TRADING.md](TRADING.md), frozen in the
`trading` row of `contract.json` and checked by `node test/trading.test.mjs`.
No quoter and no signer exist, no key is stored, and no transaction has been built,
signed or sent. POLICY R12 holds the line.

## Supabase (Chronos)

The records of the Chronos project live in Supabase. This folder holds the one piece of
code that writes to them: the edge function `relay-agent`, in `supabase/`. The Worker
holds no Supabase key. The function holds it and writes only a short allowlist of
columns.

Status: the Worker calls the function for one thing only, the project loop below, and
only when `RELAY_AGENT_URL` is set. With it unset the Worker works from KV alone, and
nothing in this folder needs Supabase to run.

## Project loop

The hub of the project loop lives in the Chronos project: `project_events`, written only
through the function `loop_event_write` (chronos-console
`server/migrations/2026-12-14-project-loop.sql`). The relay joins it as project `relay`.
Contract change, 2026-12-15: `contract.json` gained six constants (`loop_*`,
`project_default`) and a `loop` row for this. No old fact changed.

After the Worker stores a message, it sends one copy to `relay-agent` as
`{table:"project_events", rows:[row]}`:

| Route | Kind | Severity | Idempotency key |
| --- | --- | --- | --- |
| `POST /note` from `chenzo` | `owner_note` | `info` | the `key` sent, or `note:<message id>` |
| `POST /reply` | `owner_reply` | `info` | `reply:<message id>` |
| `POST /alert`, not deduped | `alert` | `alert`=`error`, `warn`=`warn`, `info`=`info` | `alert:<message id>` |
| `POST /heartbeat` | `heartbeat` | `info` | `beat:<device>:<ts>` |

The subject is the text cut to 200 characters. The payload holds the message id, the
sender, the device, the project the note is about (`about_project`) and the text. A note
from buffy, an alert the cron raises and the daily records are not copied.

The function writes each row through `loop_event_write` with project `relay` and mode
`live`, whatever the row says, and only the kinds `heartbeat`, `owner_note`,
`owner_reply`, `alert` and `status`. The idempotency key is required, so a retry is one
row. It answers one result per row: `{ok:true,id,duplicate}`, or `{ok:false,code}` with
`bad_row` (and `why`), `rpc_error`, `rpc_unreachable`, or the door's own code.

The copy is fire and forget: it runs under `ctx.waitUntil` after the answer is built,
gives up after 3 seconds, and never changes the status of the request. It is off unless
both `RELAY_AGENT_URL` (an `https://` address) and `RELAY_TOKEN` are set. A good copy
costs no KV write. A failed one adds one to `loopfail:<day>`, which `/stats` shows under
`loop.failures`. The counter is a signal, not a ledger: two failures at the same moment
can count as one.

### Switch it on (run on vdizzle, one line each, inside `relay-worker/`)

1. Deploy the function. `--no-verify-jwt` is needed: the relay token is not a Supabase JWT.

```
npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt
```

2. Make sure the function has the token. Supabase gives it `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` itself; a name that starts with `SUPABASE_` cannot be set.

```
npx supabase secrets set RELAY_TOKEN=<the same value as the Worker secret> --project-ref cgahfflzotplqsanetbb
```

3. Prove the function and the door from your own shell (one line; the token comes from
   your shell and is never printed). Run it twice: the second answer says
   `"duplicate":true`.

```
curl -sS -X POST https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent -H "Authorization: Bearer $RELAY_TOKEN" -H "content-type: application/json" --data '{"table":"project_events","rows":[{"kind":"status","subject":"loop proof","idempotency_key":"loop-proof-1"}]}'
```

4. Give the Worker the address, then deploy it after the gate is clear:

```
npx wrangler secret put RELAY_AGENT_URL
```

The value is `https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent`.

```
npx wrangler deploy
```

5. Prove the Worker side: send one note with the token in the header, then read
   `/stats`. `loop.on` must be `true` and `loop.failures` empty. To switch the loop off,
   `npx wrangler secret delete RELAY_AGENT_URL`.

## Deploy (run on vdizzle, one line each, inside `relay-worker/`)

Run all six checks first. A red check means no deploy (see [POLICY.md](POLICY.md)).
One command runs them in order and stops at the first red:

```
sh scripts/gate.sh
```

The six by hand:

```
node test/fake-kv.test.mjs
node test/regression.test.mjs
node test/components.test.mjs
node test/trading.test.mjs
node skills/check.mjs
node test/relay-agent.test.mjs
```

`test/relay-agent.test.mjs` needs Node 22.13 or newer: it loads the real TypeScript of
the function with `module.stripTypeScriptTypes`.

The same six run in GitHub Actions on every push that touches `relay-worker/`, and
once a day at 15:20 UTC (`.github/workflows/relay.yml`). That workflow is a signal, not
a stop: the Cloudflare deploy is manual, so it never blocks a deploy by itself.

Then deploy:

```
npx wrangler deploy
```

The KV id and the `RELAY_TOKEN` secret are already set, so a deploy keeps them.

The daily mail needs two more secrets, set once (`REPORT_FROM` is optional and only
for a verified Resend domain):

```
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put REPORT_TO
```

With no verified domain, Resend delivers only to the address of the Resend account,
so `REPORT_TO` must be that address. Prove the live send after the deploy with
`POST /report` and the token in the header. The
AI binding comes from `wrangler.toml`, so no API key is needed.

The address looks like `https://honeycomb-relay.<subdomain>.workers.dev`. Free plan:
100,000 requests per day.

## Strict mode

`src/index.js` and the test are ES modules. ES modules always run in strict mode, so
the Worker is strict with no directive at the top. The test proves it: a module that
assigns to an undeclared name must throw a `ReferenceError`.

## Storage and limits

Each message is one KV key `msg:<13-digit ms>-<6 hex>`, value
`{id, from, text, ts, level, device, project}`. Listing follows KV pagination. Heartbeats live in `beat:last`, alert dedup in `alert:<key>`, day records in `day:<YYYY-MM-DD>`,
project loop failures in `loopfail:<YYYY-MM-DD>` (30 days),
candles in `candle:<YYYY-MM-DDTHH:00:00Z>:<pool address>`, the last good pick in
`pick:last`, and the pool token data in `poolmeta:<pool address>`. The candle key starts with the
hour, so a list of keys is a list in time order. A candle lives 90 days, like a day
record.

The free plan gives 100,000 KV reads and 1,000 writes per day. The watchdog adds 288
reads per day. The daily scan reads about 22 block ranges and writes one record. A
busy alert channel can reach the write limit, so keep the dedup keys in use. The project
loop writes to KV only when a copy fails: one write per failure, none per message.
