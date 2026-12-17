# Components: inputs, outputs, feedback

Every part of the relay, what goes in, what comes out, and what it says when it fails.
A part with no feedback is a part that fails in silence. That is not allowed.

`test/components.test.mjs` reads the table below. Each row must name a file that
exists, and each of the three columns must hold words. A part with no row fails the
check. `test/docs.test.mjs` also checks that every route, cron, KV key, and config
value is documented and that the deploy command is exact.

## The map

| Component | File | Input | Output | Feedback when it fails |
| --- | --- | --- | --- | --- |
| Health check | src/core.js | `GET /health`, no token; any method answers | `200 {ok:true}` | Cloudflare answers 5xx if the Worker itself is down. The uptime check sees it. |
| Phone page | src/core.js | `GET /?token=`, token in the header or query | HTML with the message list, note box, and Ask AI box | The page shows a red line: "Could not load. Check the token in the link." Every 15 seconds it retries. |
| Write a note | src/core.js | `POST /note` body `{from,text}`, Bearer token, `X-Relay-Device` | `{ok,id,from,text,ts,level,device}` | 401 `bad or missing token`; 400 `body must be JSON`, `text must be a string`, `text is empty`, or `from must be "chenzo" or "buffy"`; 500 JSON on a crash or KV failure. The page prints "Send failed: status 401". |
| Write a reply | src/core.js | `POST /reply` body `{text}`, Bearer token | Same as a note, with `from` forced to `buffy` and level `info` | Same 401 and 400 answers as a note; 500 JSON on a crash or KV failure. |
| Red alert | src/core.js | `POST /alert` body `{text,level,key}`, Bearer token | `{ok,deduped,id,ts,level,text,device,pushed}` | 401 bad token; 400 `text is empty`; 500 JSON on a crash or KV failure. A repeat inside one hour answers `{ok:true,deduped:true}`. |
| Phone push | src/core.js | The `NTFY_TOPIC` secret and an alert from a core route or cron | `pushed` in the `/alert` answer: `sent`, `off`, `http <code>`, or `error` | The note is saved first, so a failed push never loses an alert. A topic that fails `^[A-Za-z0-9_-]{4,64}$` is treated as unset and `pushed` is `off`. The push error is reported in `pushed`; `POST /alert` still returns 200. |
| Keeper webhook | src/index.js | `GET /keeper`, `POST /keeper` with `KEEPER_TOKEN`, optional HMAC, JSON body | `GET` gives `{ok:true}`; `POST` gives accept, dedupe, or held JSON | 401 bad token or signature; 400 bad body, event, text, or action field; 429 after 60 per hour; 503 on KV, crypto, or push failure with `pushed:"pending"` when queued; 405 wrong method. Logs `keeper_webhook` JSON lines. |
| Keeper history | src/index.js | `GET /keeper/history` with `KEEPER_TOKEN` | `{ok:true,count,history}` newest first, at most 100 | 401 bad token; 405 wrong method; 503 on KV read failure; a damaged history value logs `store_damaged` and reads as empty. |
| Keeper replay | src/index.js | `POST /keeper/replay` with `KEEPER_TOKEN`, JSON `{key}` or `{id}` | `{ok:true,replayed:true,id,event,key,originalKey,pushed,status,ts}` | 400 bad body or no key/id; 401 bad token; 404 not stored or no text; 405 wrong method; 503 on store or push failure; logs `keeper_webhook` JSON lines. |
| Keeper pause | src/index.js | `POST /keeper/pause` with `KEEPER_TOKEN`, JSON `{paused}` | `{ok:true,paused,resumed,failed,ts}` | 400 bad body; 401 bad token; 405 wrong method; 503 on KV or held-push failure; logs `resume_damaged` for a damaged held item. |
| Keeper pending retries | src/index.js | The `*/5 * * * *` cron and `keeper:pending` | Updates `keeper:pending` and `keeper:history`; pushes due items | Store errors throw after a `keeper_webhook` log line; a damaged pending row logs `dropped_damaged`; a failed final retry is marked `failed` in history. |
| Daily report mail | src/core.js | The 15:17 cron or `POST /report`, the newest `day:` record, `RESEND_API_KEY`, `REPORT_TO`, optional `REPORT_FROM` | One plain text mail through Resend; the keeper note ends with `, report <status>` | `, report duplicate`, `, report http <code>`, or `, report error` in the note; `POST /report` answers 502 with Resend detail, 503 `sent:"off"` with the two secret names, 404 before the first daily run, 500 for a damaged day record. `RESEND_API_KEY` is hidden in error detail. |
| Request log | src/core.js | Every core route, through the one guard | One JSON line `{route,status,ms,device}` | The line holds no token and no message text. If building the line fails, the answer still goes back. Keeper routes are handled before this guard and log their own delivery events. |
| Keeper heartbeat | src/core.js | `POST /heartbeat` body `{note}`, Bearer token, `X-Relay-Device` | `{ok,ts,note,device}`, stored as `beat:last` for 7 days | 401 bad token; 500 JSON on a KV failure from the core guard. |
| Read the mailbox | src/core.js | `GET /notes?since=`, `GET /latest`, token in the header or query | `{ok,messages,notes,next}` for notes; `{ok,messages,notes}` for latest | 401 bad token; 400 `since must be a number`; 500 JSON on a KV failure. A damaged message logs a skip line. |
| Read the ledger | src/core.js | `GET /stats?days=1..30`, token in the header or query | `{ok,days,records}` newest first | 401 bad token; 400 `days must be 1 to 30`; 500 JSON on a KV failure. A damaged day record logs a skip line. |
| Ask the AI | src/core.js | `POST /ai` body `{prompt,model,system}`, Bearer token | `{ok,model,text}` | 400 `prompt is empty`; 502 `AI call failed: <reason>` or `The AI binding is missing. Check wrangler.toml.`; `RELAY_TOKEN` is hidden in the reason. |
| Embed text | src/core.js | `POST /embed` body `{text}` or `{texts}`, Bearer token | `{ok,model,width,count,vectors}` | 400 for an empty, missing, or oversized call; 502 `embedding call failed: <reason>` or `The AI binding is missing. Check wrangler.toml.`; `RELAY_TOKEN` is hidden in the reason. |
| Model list | src/core.js | `GET /ai/models`, token in the header or query | `{ok,default,models}` | 401 bad token; 405 wrong method; 404 for any unknown path; 500 JSON on a crash. |
| Watchdog | src/core.js | The `*/5 * * * *` cron and `beat:last` | One of `ok`, `stale`, `no heartbeat`, and an alert note when it is not ok | `keeper watchdog: last heartbeat N minutes ago` or `no heartbeat yet`, level `alert`, one hour dedup per key. A damaged heartbeat logs and counts as no heartbeat. A KV read failure rejects the scheduled run. |
| Daily keeper check | src/core.js | The `17 15 * * *` cron, the two Base RPC hosts | One `buffy` note with block, logs, both balances, nonce, gas, liquidations, and one `day:<date>` record | `keeper check failed at <step> (block N): <reason>` at level info; a failed block range adds `scan incomplete: <N> chunks failed`; a low balance or cheap gas adds its own alert; a failed day record write logs `day record not saved`; a failed note write logs `keeper note not saved`; a damaged stored message or day record logs a skip line. |
| Hourly candles | src/core.js | The `7 * * * *` cron, Dexscreener and GeckoTerminal, the Base RPC | One `candle:<hour>:<pool>` row per pool and one mailbox line per pool | Any failed read writes `candle <pool> <hour> rpc_failed: <reason>` at level `warn` and stores no row. A failed Dexscreener pick reuses `pick:last` and each line says `reused pick`; with no stored pick it writes one `rpc_failed` line and no row. A GeckoTerminal candidate failure is refused as `source_unavailable`; if no pick passes, the run writes one `none` line and no row. A stored-pick write failure logs `pick:last write failed`; a damaged `poolmeta`, `pick:last`, or candle row logs a line. A key already there is skipped, never rewritten. |
| Read the candles | src/core.js | `GET /candles?pool=&from=&to=`, token in the header or query | `{ok,count,candles}` oldest first | 401 `bad or missing token`; 400 `from must be an hour like 2026-12-12T07:00:00Z` or the same for `to`; 500 JSON on a KV failure. A damaged row logs a skip line and is not returned. |
| KV store | src/core.js | `env.RELAY` put, get, list | The stored JSON, plus pagination | A KV error on a core route is caught by the one guard: JSON `500 {ok:false}` with the token scrubbed, and the request log line shows the route and status. Keeper KV errors return 503 and log `store_failed`. Pending retry KV errors throw after logging. |
| Supabase writer | supabase/functions/relay-agent/index.ts | `POST` body `{table, rows}`, the shared token in `Authorization` | `{ok, table, written}` | 401 `bad or missing token`, 400 `body must be JSON` or `table is not allowed`, 422 for a bad row, 503 `The function token is not set`. |
| Candle proof | scripts/prove-candle.mjs | The real Base RPC and a memory KV | The two notes, the two candle rows and the `/candles` answers, with real numbers | A failed RPC call throws and the script stops with the reason. It needs no Cloudflare account and no token. |
| Quoter preflight | scripts/quoter-preflight.mjs | One read-only Base block, router quote, price reads, and `contract.json` caps | `PASS` or `REFUSE` with quote, costs, net, edge, and reasons | A failed RPC or price read prints `REFUSE` and the reason, exit 1. An invalid amount prints the usage line. No key, signer, or send path. `test/quoter-preflight.test.mjs` checks the pass and refuse paths in the deploy gate. |
| Write test | scripts/write-test.sh | `RELAY_TOKEN` and the Supabase project ref | One row in `agent_events`, then the function's answer `{ok, table, written}` | No token: it prints the fix and exits 2. Each later step has its own exit code, so the number names the step that failed. |
| Policy table | supabase/sql/policy_rules.sql | One run in the SQL editor | Rule rows R1 to R12, plus the view `relay_policy_gaps` | The view lists every rule with no enforcement. An empty view is the goal. |
| Device table | supabase/sql/devices.sql | One run in the SQL editor | `relay_devices`, `relay_report_queue`, two views | `relay_reports_late` lists reports not sent, `relay_devices_quiet` lists devices that did not write in a day. Empty means good. |
| Table labels | supabase/sql/table_labels.sql | One run in the SQL editor, after the tables exist | A `chain: …` comment on every table, plus the view `table_labels` | A table with no comment shows as `UNLABELLED` in `table_labels`. Edit that one comment; the label lives with the table, and this file puts it back on a fresh database. |
| Contract check | test/regression.test.mjs | contract.json, src/index.js, src/core.js, wrangler.toml, README.md | `N pass, M fail`, exit 0 or 1 | Each failure prints four lines: WHY, FIX, ALT, DOC. |
| Behaviour check | test/fake-kv.test.mjs | A fake KV, a fake AI, and a fake RPC | `PASS` or `FAIL` per check, then the count | A failed check prints its name and the detail, exit 1. |
| Component check | test/components.test.mjs | This file and docs/COMPONENTS.md | 3 counts per row and route coverage, exit 0 or 1 | A row with a missing file or an empty column fails by name; a route missing from docs/COMPONENTS.md fails. |
| Docs check | test/docs.test.mjs | README, live-vs-main, PROOFS, MAINNET, COMPONENTS files, gate.sh, wrangler.toml, and Worker source | `N pass, M fail`, exit 0 or 1 | A missing route, cron, KV key, config value, read time, deploy command, stale proof commit, or test file missing from the gate fails by name. |
| Report builder | scripts/report.mjs | The `/stats` answer or one day record, as a file or on stdin | Plain text: the day, then each problem with a fix and a link | `cannot read input`, `input is not JSON`, `no input`, `input holds no day record`, exit 2. |
| Phone setup | scripts/termux-setup.sh | One device name: `phone-a` or `phone-b` | A clone in `~/hb-relay`, `.device` written, both checks run | A wrong name prints the usage line and exits 2. `set -eu` stops on the first error. |
| GitHub check | .github/workflows/relay.yml | A push, a pull request, or 15:20 UTC | A green or red mark on the commit | A red step names the step that failed: syntax, behaviour, keeper, relay-agent, contract, components, trading, docs, quoter, or skills. |
| Frozen contract | contract.json | A route, a constant, or a forbidden pattern that must not drift | The list that the contract check reads | The check fails by name and prints WHY, FIX, ALT, and DOC. |
| Skill check | skills/check.mjs | The six skill files and the folder index | `N pass, M fail`, exit 0 or 1 | A skill with no trigger word, no index row, a body over 300 lines, or a path that is gone fails by name. |
| Deploy gate | scripts/gate.sh | The syntax pass, then nine checks, in order | One line per step, then `gate clear` | A red step stops the gate and names the step that failed, with the fix line it printed. |
| Live proof | scripts/prove-live.sh | The live Worker URL, no token | `ok` for `/health` 200 and `/keeper/history` 401 | `FAIL history: HTTP 404` means the old code is still live. It exits 2 and names the deploy command. |
| Policy record | POLICY.md | Rules R1 to R12, each traced to the APEX framework | The table of what enforces each rule and what is not enforced yet | A rule with no enforcement shows in `relay_policy_gaps` in Supabase. |
| Trading boundary | TRADING.md | The arbitrage plan, the three parts, and the frozen caps | The line between recording and moving money, in plain words | A cap with no number, a plan that names a signer that does not exist, or the promise of a profit fails the trading check by name. |
| Trading check | test/trading.test.mjs | TRADING.md, contract.json, src/index.js, and src/core.js | `N pass, M fail`, exit 0 or 1, then three `NOT CHECKED` lines | A drifted cap, a lost rule sentence, or trading text in the Worker fails by name and prints WHY, FIX, ALT, DOC. No quote and no trade are tested, and the output says so. |
| Operator guide | README.md | The 19 routes, three crons, every KV key, and every config value | The page a human reads before a deploy | The contract check fails when a listed core route has no line here; the docs check fails on a missing route, cron, KV key, config value, or deploy command. |

## Known gaps

Say them plainly:

- The live Worker is older than `main`. At `2026-12-17T06:45:22Z` plain probes found
  `GET /keeper/history`, `POST /keeper/replay`, and `POST /keeper/pause` return 404.
  The other 16 built route method pairs answer. See `../docs/RELAY-LIVE-VS-MAIN.md`.
- The phone push needs `NTFY_TOPIC`. With no valid secret the answer is `pushed:"off"`
  and nothing leaves the Worker. A live push was not proved in this pass.
- The mail sender needs `RESEND_API_KEY` and a valid `REPORT_TO`. With either missing
  nothing is sent. With no verified Resend domain it delivers only to the Resend
  account's own address. The checks use a fake Resend; a live send was not proved.
- The edge function and SQL files are separate. This pass did not call the function or
  apply the SQL.
- No always-on quoter service and no signer exist. TRADING.md describes them. The
  read-only preflight script exists and has no key or send path. No transaction has
  been built, signed, or sent.
- The live Worker does not run this code until Chenzo deploys it with his token.

## The rule

When you add a component, add its row in the same commit. The check will fail until
you do. Three columns, plain words, and the failure line a human will see.
