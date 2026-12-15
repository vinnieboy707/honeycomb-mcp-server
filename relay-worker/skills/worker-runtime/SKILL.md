---
name: worker-runtime
description: Change a route, a token check, an answer shape or a KV write in the relay Worker. Use when you touch the guard, tokenOk, readBody, addNote, raiseAlert, listKeys or the fetch wrapper, when a status code or an error text is wrong, when you add a key or a TTL, or when a rerun writes twice. Use when the user only says "add an endpoint" or "store this".
---

# Worker runtime

`src/index.js` is one file with one guard. Every route goes through `route`, and every
fault goes through the `fetch` wrapper. That wrapper turns a fault into one JSON line
with a 500 and scrubs the token. Keep that shape: it is the only reason a crash never
shows an HTML error page to the phone.

## Routes

- A write needs the token in the `Authorization` header. A query token is not enough,
  because a URL lands in a log.
- A read takes the header or `?token=`. That is the one deliberate relaxation, for the
  phone page and for a quick link.
- A bad or missing token is `401 {"ok":false,"error":"bad or missing token"}`.
- A body that is not JSON, a missing field or a bad number is `400`, and the error text
  says the shape to send.
- A known path with the wrong method is `405`, an unknown path is `404`. Add a new route
  to the `known` list or a wrong method reads as `not found`.
- A new route needs a line in `README.md` and an entry in `contract.json`, or the
  contract check fails. See `skills/rules-and-claims/SKILL.md`.

## The log line

One JSON line per request: `{route, status, ms, device}`. No token, no message text, no
header dump. A log line that throws must still return the answer. A field that could
carry a secret does not go in.

## The store

`env.RELAY` is the only store. The free plan gives 100,000 reads and **1,000 writes**
a day, so a write is a budget and a promise.

| Key | Holds | TTL |
| --- | --- | --- |
| `msg:<13 digit ms>-<6 hex>` | one message, `{id, from, text, ts, level, device}` | none |
| `beat:last` | the last heartbeat | 7 days |
| `alert:<key>` | the dedup mark of one alert | 1 hour |
| `day:<YYYY-MM-DD>` | one ledger record | none |
| `candle:<hour>:<pool>` | one candle | 90 days |
| `pick:last` | the last good pool pick | 90 days |
| `poolmeta:<pool>` | token0, token1, decimals, fee | 90 days |
| `loopfail:<YYYY-MM-DD>` | failed project loop copies that day: `{day,count,last_why,last_at}` | 30 days |

Rules for a write:

1. **Read before you write when the write repeats.** The candle reads its key and
   answers `already stored`. Two runs of one hour must never make two rows.
2. **A dedup key needs a window.** A repeat inside `ALERT_DEDUP_MS` answers
   `{ok:true,deduped:true}` and writes nothing.
3. **Save the note before the push.** A failed push loses the push, never the alert.
4. **A KV fault is not a reason to skip work.** A failed `get` falls back; a failed
   `put` of `pick:last` is caught and the candles still run.
5. **Follow the cursor.** `listKeys` pages with a cursor; one page hides records.
6. **No secret in a value.** The token is never stored, logged or echoed.

## The project loop copy

A stored note from chenzo, a reply, a stored alert and a heartbeat each send one copy to
relay-agent. The copy runs under `ctx.waitUntil` after the answer is built, so it never
holds up or changes the answer. It is off unless `RELAY_AGENT_URL` is an https address
and the relay token is set. A good copy writes nothing to KV; a failed one writes the one
`loopfail:` key. Never `await` the copy inside a route, and never put its reason, a
header or a body into the answer.

## Before you add a write

Count it. One run that writes 3 keys costs 3 of 1,000. State the daily total in the
commit message and add a check that a rerun writes nothing new. See
`skills/test-harness/SKILL.md`.
