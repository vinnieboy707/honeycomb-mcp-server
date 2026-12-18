---
name: worker-runtime
description: Change a route, a token check, an answer shape or a KV write in the relay Worker. Use when you touch the guard, tokenOk, readBody, addNote, raiseAlert, listKeys or the fetch wrapper, when a status code or an error text is wrong, when you add a key or a TTL, or when a rerun writes twice. Use when the user only says "add an endpoint" or "store this".
---

# Worker runtime

`src/index.js` is the entry module. It handles the keeper routes and sends every other
request to `src/core.js`. Every core route goes through `route`, and every core fault
goes through the `fetch` wrapper. That wrapper turns a fault into one JSON line with a
500 and scrubs the token. Keep that shape: it is the only reason a crash never shows an
HTML error page to the phone. Keeper routes catch their own faults, return JSON 503, and
write `keeper_webhook` log lines.

## Routes

- A core write needs the token in the `Authorization` header. A query token is not
  enough, because a URL lands in a log.
- A core read takes the header or `?token=`. That is the one deliberate relaxation, for
  the phone page and for a quick link.
- A bad or missing core token is `401 {"ok":false,"error":"bad or missing token"}`.
- Keeper routes use `KEEPER_TOKEN` in the Bearer header, the `keeper_token` header, or
  the `x-keeper-token` header. `RELAY_TOKEN` is not accepted there.
- A body that is not JSON, a missing field or a bad number is `400`, and the error text
  says the shape to send.
- A known path with the wrong method is `405`, an unknown path is `404`. Add a new core
  route to the `known` list in `src/core.js` or a wrong method reads as `not found`.
- A new route needs a line in `README.md`, `docs/RELAY-LIVE-VS-MAIN.md`,
  `relay-worker/COMPONENTS.md`, and `docs/COMPONENTS.md`. `test/docs.test.mjs` and
  `test/components.test.mjs` fail on a missing line. A core route also needs an entry
  in `contract.json`; the contract check fails without it.

## The log line

Core routes log one JSON line per request: `{route, status, ms, device}`. No token, no
message text, no header dump. A log line that throws must still return the answer. A
field that could carry a secret does not go in. Keeper routes run before the core guard
and log `keeper_webhook` JSON lines for delivery, retry, store, replay, and pause events
with the four keeper secrets redacted as `[hidden]`.

## The store

`env.RELAY` is the only store. The free plan sets KV and request quotas outside this
repo, so a write is a budget and a promise.

| Key | Holds | TTL |
| --- | --- | --- |
| `msg:<13 digit ms>-<6 hex>` | one message, `{id, from, text, ts, level, device}` | none |
| `alert:<key>` | the dedup mark of one alert | 2 hours |
| `beat:last` | the last heartbeat | 7 days |
| `day:<YYYY-MM-DD>` | one ledger record | 90 days |
| `candle:<hour>:<pool>` | one candle | 90 days |
| `pick:last` | the last good pool pick | 90 days |
| `poolmeta:<pool>` | token0, token1, decimals, fee | 90 days |
| `keeper:dedupe:<id>` | the 24 hour dedupe mark | 24 hours |
| `keeper:rate:<hour>` | the hourly flood counter | 2 hours |
| `keeper:pending` | failed or held deliveries | none; no size cap |
| `keeper:history` | newest 100 delivery rows | none |
| `keeper:paused` | the pause flag | none |
| `loopfail:<YYYY-MM-DD>` | failed project loop copies that day: `{day,count,last_why,last_at}` | 30 days |

Rules for a write:

1. **Read before you write when the write repeats.** The candle reads its key and
   answers `already stored`. Two runs of one hour must never make two rows.
2. **A dedup key needs a window.** A repeat inside `ALERT_DEDUP_MS` answers
   `{ok:true,deduped:true}` and writes nothing.
3. **Save the note before the push.** A failed push loses the push, never the alert.
4. **A KV fault is loud.** A failed get falls back where the code is designed to,
   logs the failure, and names the reason in the answer or note. A failed put of
   `pick:last` is caught, logs `pick:last write failed`, adds a warning, and the
   candles still run. Every catch logs or names a warning in the answer.
5. **Follow the cursor.** `listKeys` pages with a cursor; one page hides records. A
   list answer with no keys array, or a list still incomplete at 200 pages, logs the
   reason and throws so the route answers 500 instead of returning a partial list.
6. **No secret in a value.** The token is never stored, logged or echoed.
7. **A damaged stored record is not silent.** It logs a skip or `store_damaged` line.
   A route answer adds `partial:true`, `skipped`, and `warnings`; a damaged keeper
   store value answers 503. Never read a damaged value as empty, false, or zero.
8. **No empty-list fallback on a chain or AI answer.** A non-list reply is an error
   (`eth_getLogs returned no log list`), never an empty list.

## The project loop copy

A stored note from chenzo, a reply, a stored alert and a heartbeat each send one copy to
relay-agent. The copy runs under `ctx.waitUntil` after the answer is built, so it never
holds up or changes the answer. It is off unless `RELAY_AGENT_URL` is an https address
and `RELAY_DEVICE_KEY` and `RELAY_DEVICE_PUB` are set. Each copy is signed as the
Worker's approved device (`signLoopBody` in `src/core-base.js`); the key is imported once
per isolate, never exported, never logged and never written to KV. A good copy writes nothing to KV; a failed one writes the one
`loopfail:` key. Never `await` the copy inside a route, and never put its reason, a
header or a body into the answer.

## Before you add a write

Count it. One run that writes 3 keys costs 3 writes. State the daily total in the commit
message and add a check that a rerun writes nothing new. See
`skills/test-harness/SKILL.md`.
