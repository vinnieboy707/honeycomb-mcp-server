# Honeycomb relay - vocabulary index

Every word below is used in `src/index.js`, `src/core.js`, `wrangler.toml`,
`README.md`, or the tests. The meaning here is the meaning in this folder. It is not
a general glossary.

| Word | Means here |
| --- | --- |
| Worker | One small program that Cloudflare runs at a public HTTPS address. It has no server of its own. |
| Binding | A name in `wrangler.toml` that gives the Worker a resource, for example `RELAY` for the KV store or `AI` for Workers AI. No key is needed. |
| KV namespace | Cloudflare's key-value store. Every message is one key with one value. |
| Key | The name of one stored item, for example `msg:0001765500000000-a1b2c3`. |
| Record | The JSON value stored under a key. A message record is `{id, from, text, ts, level, device}`. |
| Token | The shared secret in `RELAY_TOKEN` for core routes. Writes send it in the `Authorization: Bearer` header. Reads may also send `?token=`. Keeper routes use a separate `KEEPER_TOKEN`. |
| Worker device | `relay-worker`, the Worker's own entry in `public.devices`. Its Ed25519 key (`RELAY_DEVICE_KEY`) signs project loop copies to `relay-agent`, nothing else. Not a wallet key. Revoke it in the portal to stop the copies. |
| Bearer token | The header form: `Authorization: Bearer <token>`. It keeps the secret out of the address bar. |
| Constant-time compare | A compare that reads every character, so the time taken does not show where a wrong token differs. |
| Note | A message in the mailbox: `from`, `text`, time, level, and device. |
| Level | The weight of a message: `alert` (red on the page), `warn`, or `info` (plain). |
| Alert | A message with level `alert`. The page shows it in red and puts `(!)` in the title. If `NTFY_TOPIC` is set, the core alert path also pushes to the phone. |
| Dedup key | A short name you send with an alert. The same key inside one hour is dropped, so the phone does not flood. The alert dedup key and the keeper webhook dedup key are separate. |
| Heartbeat | A short signal the keeper posts every few minutes to say it is alive. It is stored as `beat:last`. |
| Keeper | The outside bot on Base that sweeps borrowers and can repay them. It is not part of this Worker. |
| Watchdog | The 5 minute cron part that reads the heartbeat and raises an alert when the heartbeat is old or missing. |
| Cron | A schedule in `wrangler.toml`. This Worker has three: daily at 15:17 UTC (`17 15 * * *`), every 5 minutes (`*/5 * * * *`), and minute 7 of every hour (`7 * * * *`). |
| Keeper check | The daily read-only job: block, logs, two balances, nonce, gas, liquidations. It writes one message and one day record. |
| Ledger | The day records in `day:<date>`, read through `GET /stats`. It holds counts and balances, not USD. |
| Day record | One JSON item per day with the numbers the daily check found. |
| Chunk | A block range of 2000 blocks. The daily scan reads the last day of Aave events in chunks so no single call is too large. Candle chunks are 6000 blocks. |
| Fallback | The second RPC endpoint, `https://mainnet.base.org`. It is used when the first one fails. |
| RPC | The JSON interface to the Base chain. This Worker only reads from it. |
| Project loop | The hub in the Chronos project: `project_events`, written only through `loop_event_write`. The relay joins it as project `relay`. |
| Project | Two meanings. On a message, `project` is a label: the project the note is about (default `relay`). In the loop, the project is who wrote the row, and for the relay it is always `relay`. The label goes into the row as `payload.about_project`. |
| Idempotency key | The `key` of a note, or `note:<id>`, `reply:<id>`, `alert:<id>`, `beat:<device>:<ts>`. The hub keeps one row per key, so a retry is safe. Not the same as the alert's dedup key. |
| Wei | The smallest unit of ETH. 1 ETH is 10^18 wei. The Worker prints 6 decimals of ETH. |
| Gwei | The unit for the gas price. 1 gwei is 10^-9 ETH. |
| LiquidationCall | The Aave event emitted when a borrower is liquidated. The operator address sits in the event data, not in a topic. |
| Prompt | The text you send to `/ai`. It is cut to 8000 characters before it is sent. |
| System prompt | An optional instruction sent ahead of the prompt. It sets the tone or the limit of the answer. |
| Model | One Workers AI model, named by an id such as `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. |
| Embedding | A list of numbers that stands for a text. `/embed` returns one list per text; the response includes the width. |
| Vector | One embedding, as an array of numbers. |
| Strict mode | The JavaScript mode that refuses to create a global by accident. ES modules always run in strict mode, so the Worker is strict without a directive. |
| Keeper webhook | `POST /keeper`. It reports one keeper event to KV, history, and optionally the phone. It cannot sign or move money. |
| Pending list | `keeper:pending`. It holds failed phone pushes for retry and events held while paused. |
| Pause flag | `keeper:paused`. While true, new keeper events are held and the 5 minute cron does not push. |
| Delivery history | `keeper:history`. It holds the newest 100 delivery rows and supports replay. |
| Replay | `POST /keeper/replay`. It sends one stored delivery to the phone again and adds a new history row. |
| Supabase | The hosted Postgres service that holds the Chronos records. The Worker does not call Supabase and holds no Supabase key. |
| Edge function | A small program that Supabase runs at `.../functions/v1/<name>`. `relay-agent` is a separate function in `supabase/`; the Worker does not call it yet. |
| Chronos | The Supabase project `cgahfflzotplqsanetbb` with the trading and agent tables. |
| Service role key | The Supabase key that skips row rules. Only the edge function holds it, never the Worker. |
| Allowlist | The short list of columns the edge function may write. Anything outside it is dropped. |
| Finding | A row in `ai_findings`: a problem the AI saw, plus a proposed fix, waiting for the owner to approve or reject it. |
| Agent event | A row in `agent_events`: what an agent did or saw, with a severity. |

## Words from the wider repo, used here with the same meaning

| Word | Means in this repo |
| --- | --- |
| Canon | The documents in `canon/` that hold the agreed spec and runbook. |
| Cell | One named part of the honeycomb system, for example CELL ALPHA. |
| Vault | The SQLite store for chat history and memory inside the Python server. It is not used by the relay. |

## Adding a word

Add a row when a new word appears in code, docs, or an endpoint name and a reader
could take it two ways. One row, one line, plain words. Then use the same word in
the README.
