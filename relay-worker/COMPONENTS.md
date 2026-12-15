# Components: inputs, outputs, feedback

Every part of the relay, what goes in, what comes out, and what it says when it fails.
A part with no feedback is a part that fails in silence. That is not allowed.

`test/components.test.mjs` reads the table below. Each row must name a file that
exists, and each of the three columns must hold words. A part with no row fails the
check.

## The map

| Component | File | Input | Output | Feedback when it fails |
| --- | --- | --- | --- | --- |
| Health check | src/index.js | `GET /health`, no token | `{ok:true}` | Cloudflare answers 5xx if the Worker itself is down. The uptime check sees it. |
| Phone page | src/index.js | `GET /?token=`, the token in the address | HTML with the message list, the note box and the Ask AI box | The page shows a red line: "Could not load. Check the token in the link." Every 15 seconds it tries again. |
| Write a note | src/index.js | `POST /note` body `{from,text,project?,key?}`, Bearer token, `X-Relay-Device` | `{ok,id,ts,level,device,project,loop}` | 401 `bad or missing token`, 400 `body must be JSON`, `text must be a string`, `text is empty`, `from must be "chenzo" or "buffy"`, `project must be 2 to 32 of a-z, 0-9 and _, starting with a letter`, `key must be 1 to 128 visible characters`. The page prints "Send failed: status 401". |
| Project loop copy | src/index.js | A stored note from chenzo, a reply, a stored alert or a heartbeat; the `RELAY_AGENT_URL` and `RELAY_TOKEN` secrets | One `{table:"project_events",rows:[row]}` call to relay-agent under `ctx.waitUntil`; `loop` in the answer: `queued`, `off` or `skipped` | The request answer never changes. A timeout (3 s), an HTTP error or a refused row adds one to `loopfail:<day>` with `last_why` (`timeout`, `http <code>`, `refused <code>`, `error`), shown by `/stats` under `loop.failures`. `loop.on:false` means a secret is missing or the address is not https. |
| Write a reply | src/index.js | `POST /reply` body `{text}`, Bearer token | Same as a note, with `from` forced to `buffy` | The same 401 and 400 answers as a note. |
| Red alert | src/index.js | `POST /alert` body `{text,level,key}`, Bearer token | `{ok,deduped,id,ts,level,text,device}` | 401 bad token, 400 `text is empty`. A repeat inside one hour answers `{ok:true,deduped:true}` so the phone is not flooded. |
| Phone push | src/index.js | The `NTFY_TOPIC` secret, and an alert from any route | `pushed` in the `/alert` answer: `sent`, `off`, `http 500` or `error` | The note is saved first, so a failed push never loses an alert. A topic with a space or a symbol is refused, not sent. `off` means no topic is set. |
| Daily report mail | src/index.js | The 15:17 cron or `POST /report`, the newest `day:` record, the `RESEND_API_KEY` and `REPORT_TO` secrets | One plain text mail through Resend; the keeper note ends with `, report sent` | `, report duplicate`, `, report http <code>` or `, report error` in the note; `POST /report` answers 502 with Resend's reason, 503 `sent:"off"` with the two secret names, 404 before the first daily run. The key is scrubbed from every reason and never stored. |
| Request log | src/index.js | Every request, through the one guard | One JSON line: `{route, status, ms, device}` | The line holds no token and no message text. If building the line fails, the answer still goes back. |
| Keeper heartbeat | src/index.js | `POST /heartbeat` body `{note}`, Bearer token, `X-Relay-Device` | `{ok,ts,note,device}`, stored as `beat:last` for 7 days | 401 bad token, or 400 when the heartbeat could not be saved. The watchdog then reports it. |
| Read the mailbox | src/index.js | `GET /notes?since=`, `GET /latest`, token in the header or the query | `{ok,messages,notes,next}` | 401 bad token, 400 `since must be a number`. |
| Read the ledger | src/index.js | `GET /stats?days=1..30` | `{ok,days,records,loop:{on,failures}}` | 401 bad token, 400 `days must be 1 to 30`. |
| Ask the AI | src/index.js | `POST /ai` body `{prompt,model,system}`, Bearer token | `{ok,model,text}` | 400 `prompt is empty`, 502 `AI call failed: <reason>`, 502 `The AI binding is missing. Check wrangler.toml.` The token is scrubbed from the reason. |
| Embed text | src/index.js | `POST /embed` body `{text}` or `{texts}`, Bearer token | `{ok,model,width,count,vectors}` | 400 for an empty or oversized call, 502 `embedding call failed: <reason>`. |
| Model list | src/index.js | `GET /ai/models` | `{ok,default,models}` | 401 bad token, 404 for any unknown path. |
| Watchdog | src/index.js | The 5 minute cron, plus `beat:last` | One of `ok`, `stale`, `no heartbeat`, and an alert note when it is not ok | `keeper watchdog: last heartbeat N minutes ago` or `no heartbeat yet`, level `alert`, one hour dedup per key. |
| Daily keeper check | src/index.js | The 15:17 cron, the two Base RPC hosts | One `buffy` note with block, logs, both balances, nonce, gas, liquidations, and one `day:<date>` record | `keeper check failed at <step> (block N): <reason>`. A failed block range adds `scan incomplete: N chunks failed`. A low balance or cheap gas adds its own alert. |
| Hourly candles | src/index.js | The 7 minute cron, the Dexscreener search and the GeckoTerminal pools the hunter uses, the Base RPC | One `candle:<hour>:<pool>` row per pool: open, high, low, close, volume, swaps, calls, and one mailbox line per pool | Any failed read writes `candle <pool> <hour> rpc_failed: <reason>` at level `warn` and stores no row, so there is never a half candle. A failed pick reuses `pick:last` and each line says `reused pick`; with no stored pick the run writes one `rpc_failed` line and no row. A live pick with fewer pools than the stored one keeps the stored pick and says so in one line, so the fallback cannot shrink; the stored pool the live pick missed is candled too, with `pick: "reused"` and `pickStoredAt`, so the hour has no hole. A run with no head block names the RPC reason. A key already there is skipped, never rewritten. |
| Read the candles | src/index.js | `GET /candles?pool=&from=&to=`, token in the header or the query | `{ok,count,candles}` oldest first | 401 `bad or missing token`, 400 `from must be an hour like 2026-12-12T07:00:00Z` or the same for `to`. A damaged row is skipped, not returned. |
| KV store | src/index.js | `env.RELAY` put, get, list | The stored JSON, plus pagination | A KV error is caught by the one guard: the answer is JSON `500 {ok:false}` with the token scrubbed, and the request log line shows the route and the status. |
| Supabase writer | supabase/functions/relay-agent/index.ts | `POST` body `{table, rows}`, the shared token in `Authorization` | `{ok, table, written}` | 401 `bad or missing token`, 400 `body must be JSON` or `unknown table`, 422 for a bad row, 503 `RELAY_TOKEN is not set for this function`. |
| Loop door writer | supabase/functions/relay-agent/index.ts | `POST` body `{table:"project_events", rows}` (1 to 50), the shared token in `Authorization` | `{ok, table, project:"relay", mode:"live", results}`, one result per row from `loop_event_write` | 401 bad token, 400 `rows must be 1..50`, 503 `Supabase env is missing`. A bad row answers `{ok:false,code:"bad_row",why}` naming the field; the door's own refusal (`kind_not_allowed`, `bad_field`) comes back as it is; `rpc_error` with the status, or `rpc_unreachable`. The service key is never in an answer. |
| Candle proof | scripts/prove-candle.mjs | The real Base RPC and a memory KV | The two notes, the two candle rows and the `/candles` answers, with real numbers | A failed RPC call throws and the script stops with the reason. It needs no Cloudflare account and no token. |
| Write test | scripts/write-test.sh | `RELAY_TOKEN` and the Supabase project ref | One row in `agent_events`, then the function's answer `{ok, table, written}` | No token: it prints the fix and exits 2. Each later step has its own exit code, so the number names the step that failed. |
| Policy table | supabase/sql/policy_rules.sql | One run in the SQL editor | Rule rows R1 to R12, plus the view `relay_policy_gaps` | The view lists every rule with no enforcement. An empty view is the goal. |
| Device table | supabase/sql/devices.sql | One run in the SQL editor | `relay_devices`, `relay_report_queue`, two views | `relay_reports_late` lists reports not sent, `relay_devices_quiet` lists devices that did not write in a day. Empty means good. |
| Table labels | supabase/sql/table_labels.sql | One run in the SQL editor, after the tables exist | A `chain: …` comment on every table, plus the view `table_labels` | A table with no comment shows as `UNLABELLED` in `table_labels`. Edit that one comment; the label lives with the table, and this file puts it back on a fresh database. |
| Contract check | test/regression.test.mjs | contract.json, src/index.js, wrangler.toml, README.md | `N pass, M fail`, exit 0 or 1 | Each failure prints four lines: WHY, FIX, ALT, DOC. |
| Behaviour check | test/fake-kv.test.mjs | A fake KV, a fake AI and a fake RPC | `PASS` or `FAIL` per check, then the count | A failed check prints its name and the detail, exit 1. |
| Component check | test/components.test.mjs | This file | 3 counts per row, exit 0 or 1 | A row with a missing file or an empty column fails by name. |
| Report builder | scripts/report.mjs | The `/stats` answer or one day record, as a file or on stdin | Plain text: the day, then each problem with a fix and a link | `cannot read input`, `input is not JSON`, `no input`, `input holds no day record`, exit 2. |
| Phone setup | scripts/termux-setup.sh | One device name: `phone-a` or `phone-b` | A clone in `~/hb-relay`, `.device` written, both checks run | A wrong name prints the usage line and exits 2. `set -eu` stops on the first error. |
| GitHub check | .github/workflows/relay.yml | A push, a pull request, or 15:20 UTC | A green or red mark on the commit | A red step names the step that failed: syntax, behaviour, contract, components, trading, skills, project loop. |
| Frozen contract | contract.json | A route, a constant or a forbidden pattern that must not drift | The list that the contract check reads | The check fails by name and prints WHY, FIX, ALT and DOC. |
| Skill check | skills/check.mjs | The six skill files and the folder index | `N pass, M fail`, exit 0 or 1 | A skill with no trigger word, no index row, a body over 300 lines or a path that is gone fails by name. |
| Loop check | test/relay-agent.test.mjs | The real function with its types stripped, the real Worker, a fake `loop_event_write` door on 127.0.0.1 | `PASS` or `FAIL` per check, then the count | A failed check prints its name and the detail, exit 1. On Node older than 22.13 it fails by name with the fix. |
| Deploy gate | scripts/gate.sh | The syntax pass, then the six checks, in order | One line per step, then `gate clear` | A red step stops the gate and names the step that failed, with the fix line it printed. |
| Live proof | scripts/prove-live.sh | The live Worker URL, no token | `ok` for health and for `/candles` 401 | `FAIL candles: HTTP 404` means the old code is still live. It exits 2 and names the deploy command. |
| Policy record | POLICY.md | Rules R1 to R12, each traced to the APEX framework | The table of what enforces each rule, and an honest list of what is not enforced yet | A rule with no enforcement shows in `relay_policy_gaps` in Supabase. |
| Trading boundary | TRADING.md | The arbitrage plan, the three parts and the frozen caps | The line between recording and moving money, in plain words | A cap with no number, a plan that names a signer that does not exist, or the promise of a profit fails the trading check by name. |
| Trading check | test/trading.test.mjs | TRADING.md, contract.json and src/index.js | `N pass, M fail`, exit 0 or 1, then three `NOT CHECKED` lines | A drifted cap, a lost rule sentence or trading text in the relay fails by name and prints WHY, FIX, ALT, DOC. No quote and no trade are tested, and the output says so. |
| Operator guide | README.md | The routes, the two crons and the deploy steps | The page a human reads before a deploy | The contract check fails when a route in the code has no line here. |

## Known gaps

Say them plainly:

- The phone push needs one secret, `NTFY_TOPIC`. With no secret the answer is
  `pushed:"off"` and nothing leaves the Worker.
- The mail sender needs two secrets, `RESEND_API_KEY` and `REPORT_TO`. With either
  missing nothing is sent. With no verified Resend domain it delivers only to the
  Resend account's own address. The checks use a fake Resend; the live send is proved
  only by `POST /report` after a deploy.
- The edge function is deployed and answers 401 to a caller with no token. A real write
  with the token is not tested yet. The `project_events` path is not deployed until the
  owner runs the deploy in README.md, "Project loop"; the checks use a fake database
  door, and the live door is proved only by the one `curl` written there.
- The project loop copies only routed writes. An alert the 5 minute cron raises and the
  daily records are not copied, and a note from buffy is not an owner note.
- The live Worker does not run this code until you deploy it.
- No quoter and no signer exist. TRADING.md describes them. Nothing runs them, no
  key is stored and no transaction has been built, signed or sent.

## The rule

When you add a component, add its row in the same commit. The check will fail until
you do. Three columns, plain words, and the failure line a human will see.
