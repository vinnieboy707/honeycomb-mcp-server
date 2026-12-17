# Relay webhook gateway

The relay has keeper webhook routes: `POST /keeper`, `GET /keeper/history`,
`POST /keeper/replay` and `POST /keeper/pause`. They report only. They cannot
sign, send, approve or move money.

## Routes

| Route | Method | Auth | Answer |
| --- | --- | --- | --- |
| `/keeper` | `GET` | `KEEPER_TOKEN` | `200 {ok:true}`, or `401` |
| `/keeper` | `POST` | `KEEPER_TOKEN` | `200` on accept, `401`, `400`, `429`, or `503` |
| `/keeper/history` | `GET` | `KEEPER_TOKEN` | `200 {ok:true,count,history}`, `401`, or `503` |
| `/keeper/replay` | `POST` | `KEEPER_TOKEN` | `200` on replay, `400`, `401`, `404`, or `503` |
| `/keeper/pause` | `POST` | `KEEPER_TOKEN` | `200` on pause or resume, `400`, `401`, or `503` |

Send `KEEPER_TOKEN` as `Authorization: Bearer <token>`, `KEEPER_TOKEN`, or
`x-keeper-token`. A wrong or missing token is `401 bad or missing token`.
No route pushes the phone before the token check passes.

## Signature

Signature is optional. Set the Worker secret `KEEPER_HMAC_SECRET` to turn it on
for `POST /keeper`. The sender adds this header:

```text
X-Keeper-Signature: sha256=<hex>
```

The hex value is HMAC-SHA256 with `KEEPER_HMAC_SECRET` over the exact raw
request body bytes. The relay computes the same value and compares the two
with a timing-safe compare.

- When `KEEPER_HMAC_SECRET` is set, a missing or bad signature is `401`.
- The keeper token check still runs on every call.
- When `KEEPER_HMAC_SECRET` is not set, the signature header is ignored and the
  route behaves as it did before. The phone keeper keeps working.
- `POST /keeper/replay` and `POST /keeper/pause` use the keeper token check.

## Event body

`POST /keeper` takes one JSON object:

```json
{"event":"keeper_restart","text":"[KEEPER] webhook path","key":"webhook-test"}
```

`event` must be one of the keeper event kinds. `text` is required and is cut
to 400 characters. `key` is optional. An event that asks for an action
(`action`, `send`, `sign`, `calldata`, `tx`, `privateKey`, and the other action
names in `relay-worker/src/index.js`) is refused with `400`.

## Dedupe

The relay uses the event `key` as the dedupe key. When no `key` is sent, it uses
the SHA-256 hash of the raw request body.

- A seen key is stored in KV under `keeper:dedupe:<key>` with a 24 hour TTL
  (`86400` seconds).
- A repeat inside 24 hours returns `200` with `deduped: true` and
  `pushed: "off"`. It does not send a second phone alert.
- A new key is a miss and is pushed normally.
- The existing flood limit still applies: at most 60 accepted events per hour,
  then `429`.

## Temporary failure and 503

A temporary failure returns `503` instead of `200` so the keeper retries.

- If KV cannot be read or written, the route returns `503` with `ok:false` and
  an error that names the store failure. The token and HMAC secret are never
  put in the error.
- If the phone push fails, `POST /keeper` saves the event to the pending list
  and returns `503` with `pushed:"pending"` and `queued:true`.
- An error is never swallowed. A store failure is logged as a JSON line with
  `status:"store_failed"`; a push attempt is logged with its attempt number.
- KV read and write errors on the history, replay and pause routes also return
  `503` and log the failure with secrets redacted.

## Retry with backoff

A failed phone push is saved in KV under `keeper:pending`. The 5 minute cron
tick looks for due items and tries the phone again. While the pause flag is
set, the cron does not push.

| Attempt | When it runs | Wait before it |
| --- | --- | --- |
| Initial POST | On the request | none |
| Retry 1 | First 5 minute cron tick after 1 minute | about 1 minute |
| Retry 2 | After retry 1 fails | about 5 minutes |
| Retry 3 | After retry 2 fails | about 30 minutes |
| Retry 4 | After retry 3 fails | about 120 minutes |

If retry 4 fails, the delivery is marked `failed` with `attempts: 5` and leaves
the pending list. The cron stops retrying it. If a retry succeeds, the delivery
is marked `sent` and leaves the pending list.

Each attempt writes one JSON log line with the event, key, status and attempt
number. The message text is not logged.

## Replay

`POST /keeper/replay` re-sends one stored delivery to the phone. The body names
the delivery by `key` or by history `id`:

```json
{"key":"webhook-test"}
```

```json
{"id":"k-..."}
```

- A body that is not JSON or names no delivery is `400`.
- A token that is wrong or missing is `401` and nothing is sent.
- A key or history id that is not stored is `404` and nothing is sent.
- The relay sends the stored event text to the phone again.
- The relay adds a new history row with `replayed:true` and the original `key`
  (and `originalKey`). The old row stays in the list.
- The answer holds `ok:true`, `replayed:true`, `id`, `event`, `key`,
  `pushed` and `ts`.
- If the replay push fails, the relay returns `503`, adds a pending item and
  records a history row with `replayed:true` and `status:"pending"`.
- Replay sends the stored event now. The pause flag holds new `POST /keeper`
  events; it does not block an operator replay.

## Pause and resume

`POST /keeper/pause` takes one JSON object with a boolean `paused` field:

```json
{"paused":true}
```

```json
{"paused":false}
```

The flag is stored in KV under `keeper:paused` as JSON with `paused` and `ts`.
A bad body is `400`. A KV read or write error is `503`.

While paused:

- A new `POST /keeper` event still checks the token, signature, dedupe and
  flood limit.
- The event is saved to `keeper:pending` with `status:"held"` and
  `held:true`. It is not pushed to the phone.
- The history row has `status:"held"` and `attempts:0`.
- The answer is `200` with `paused:true`, `held:true` and `pushed:"held"`.
- The 5 minute cron does not push while the flag is set.

On resume with `{"paused":false}`:

- The relay reads the pending list, sets the flag to false, then pushes every
  held event to the phone in arrival order.
- Each successful push removes the item from pending and adds a history row
  with `status:"resumed"`, `attempts:1`, `resumed:true` and the original key.
  The old `held` row stays in history.
- The answer holds `ok:true`, `paused:false`, `resumed` (count) and `failed:0`.
- If a held push fails, the item stays in pending with `status:"held"` and the
  route returns `503`.

## Delivery history

The relay keeps the newest 100 deliveries in KV under `keeper:history`. Each
row holds:

| Field | Meaning |
| --- | --- |
| `id` | Unique delivery id, used by replay |
| `time` | ISO UTC time when the event first arrived |
| `event` | The keeper event kind |
| `key` | The dedupe key: the sent `key`, or `sha256:<hex>` of the raw body |
| `status` | `sent`, `off`, `pending`, `failed`, `held`, or `resumed` |
| `attempts` | Total push attempts so far |
| `text` | Stored event text, used by replay |
| `replayed` | `true` on a replay row |
| `originalKey` | The original key on a replay row |
| `resumed` | `true` on a resume row |

Older rows saved before this change can lack `id`, `text`, `replayed` and
`resumed`.

`GET /keeper/history` needs the same `KEEPER_TOKEN` as the other keeper routes.
It answers `{"ok":true,"count":N,"history":[...]}` with the newest row first.
It answers `401` for a bad or missing token, `405` for a method other than
`GET`, and `503` if the store cannot be read.
