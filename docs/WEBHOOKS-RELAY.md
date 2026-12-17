# Relay webhook gateway

The relay has keeper webhook routes: `GET /keeper`, `POST /keeper`,
`GET /keeper/history`, `POST /keeper/replay`, and `POST /keeper/pause`. They report
only. They cannot sign, send, approve, or move money.

## Routes

| Route | Method | Auth | Answer |
| --- | --- | --- | --- |
| `/keeper` | `GET` | `KEEPER_TOKEN` | `200 {ok:true}`, `401`, or `405` |
| `/keeper` | `POST` | `KEEPER_TOKEN` | `200` on accept, dedupe, or held event; `400`, `401`, `405`, `429`, or `503` |
| `/keeper/history` | `GET` | `KEEPER_TOKEN` | `200 {ok:true,count,history}`, `401`, `405`, or `503` |
| `/keeper/replay` | `POST` | `KEEPER_TOKEN` | `200` on replay; `400`, `401`, `404`, `405`, or `503` |
| `/keeper/pause` | `POST` | `KEEPER_TOKEN` | `200` on pause or resume; `400`, `401`, `405`, or `503` |

Send `KEEPER_TOKEN` as `Authorization: Bearer <token>`, in the `keeper_token` header,
or in the `x-keeper-token` header. `RELAY_TOKEN` is not accepted on these routes. A
wrong or missing token is `401 bad or missing token`. A known keeper path with the
wrong method is `405 method not allowed` before the token check. No route pushes the
phone before the token check passes. The `GET /keeper` and `GET /keeper/history` routes
do not write KV or push the phone.

## Signature

Signature is optional. Set the Worker secret `KEEPER_HMAC_SECRET` to turn it on for
`POST /keeper`. The sender adds this header:

```text
X-Keeper-Signature: sha256=<hex>
```

The hex value is HMAC-SHA256 with `KEEPER_HMAC_SECRET` over the exact raw request body
bytes. The relay computes the same value and compares the two with the constant-time
`same` helper.

- When `KEEPER_HMAC_SECRET` is set, a missing or bad signature is `401 bad or missing signature`.
- The keeper token check still runs on every call.
- When `KEEPER_HMAC_SECRET` is not set, the signature header is ignored.
- A crypto work failure returns `503 signature check failed: <reason>`.
- `POST /keeper/replay` and `POST /keeper/pause` use only the keeper token check. They
  do not check an HMAC signature.

## Event body

`POST /keeper` takes one JSON object:

```json
{"event":"keeper_restart","text":"[KEEPER] webhook path","key":"webhook-test"}
```

`event` must be a string in this list:

`liquidation_found`, `optimal_range`, `liquidation_sent`, `send_refused`, `revert`,
`gas_problem`, `balance_problem`, `health_read_failed`, `health_warning`,
`keeper_down`, `keeper_restart`.

`text` is required, trimmed, and cut to 400 characters. `key` is optional, trimmed,
and cut to 80 characters. When no `key` is sent, the relay uses `sha256:<hex>` of the
raw body as the dedupe id.

These action field names, with case and `_` or `-` ignored, are refused with `400`:
`action`, `send`, `sign`, `signed`, `signer`, `calldata`, `tx`, `transaction`,
`privatekey`, `mnemonic`, `secret`, `allowance`, `approve`. The error lists the field
name it found. A body that is not a JSON object is `400`.

Phone priority is high with tags `rotating_light` for these events: `optimal_range`,
`liquidation_sent`, `send_refused`, `revert`, `gas_problem`, `balance_problem`,
`health_read_failed`, `health_warning`, `keeper_down`. The other two events,
`liquidation_found` and `keeper_restart`, use default priority and tags
`information_source`. The push title is `aave-keeper-base: <event>`.

## Dedupe

The relay uses the event `key` as the dedupe id. When no `key` is sent, it uses the
SHA-256 hash of the raw request body.

- A seen key is stored in KV under `keeper:dedupe:<id>` with a 24 hour TTL
  (`86400` seconds). The value is the epoch milliseconds as text.
- A repeat inside 24 hours returns `200` with `ok:true`, `deduped:true`,
  `pushed:"off"`, `event`, `key`, and `ts`. It does not send a second phone alert.
- A new key is a miss and is pushed normally.
- The dedupe check runs before the pause flag and the flood limit.

## Flood limit

At most 60 events per hour pass the rate check. The counter key is
`keeper:rate:<hour>`, where `<hour>` is `floor(epoch ms / 3600000)`, with a 2 hour TTL.
The check runs before the pause flag and the phone push. The 61st event in that hour
returns `429 {"ok":false,"error":"rate limited: 60 message(s) this hour","pushed":"off"}`.
The counter is saved only when the delivery save succeeds; if a KV write fails, the
route returns 503 and the counter is not persisted.

## Temporary failure and 503

A temporary failure returns `503` instead of `200` so the keeper retries.

- If KV cannot be read or written, the route returns `503` with `ok:false` and an
  error that names the store failure. `KEEPER_TOKEN`, `KEEPER_HMAC_SECRET`,
  `RELAY_TOKEN`, and `NTFY_TOPIC` are redacted as `[hidden]` in keeper logs and store
  errors.
- If the phone push fails, `POST /keeper` tries to save the event to `keeper:pending`.
  When that save succeeds, it returns `503` with `pushed:"pending"` and `queued:true`.
  When the save fails, it returns `503` with the store error.
- A store failure logs a JSON line with `keeper_webhook.status:"store_failed"`. A push
  attempt logs its attempt number. Message text is not logged.
- KV read and write errors on history, replay, and pause routes also return `503` and
  log the failure with secrets redacted.

## Retry with backoff

A failed phone push is saved in `keeper:pending`. The 5 minute cron tick looks for due
items and tries the phone again. While `keeper:paused` is true, the cron does not push
new held items or due pending items.

| Attempt | When it runs | Wait before it |
| --- | --- | --- |
| Initial POST | On the request | none |
| Retry 1 | First 5 minute cron tick at or after 1 minute | at least 1 minute |
| Retry 2 | After retry 1 fails | 5 minutes |
| Retry 3 | After retry 2 fails | 30 minutes |
| Retry 4 | After retry 3 fails | 120 minutes |

If retry 4 fails, the delivery is marked `failed` with `attempts: 5` and leaves the
pending list. The cron stops retrying it. If a retry succeeds, the delivery is marked
`sent` and leaves the pending list. Each initial and retry push attempt writes one JSON
log line with the event, key, status, and attempt number.

`keeper:pending` has no TTL and no size cap. Held events add to it while paused. Keep
the pause period short and watch the list length.

## Replay

`POST /keeper/replay` re-sends one stored delivery to the phone. The body names the
delivery by `key` or by history `id`. `historyId` and `history_id` are also read as an
id. If both an id and a key are sent, the id is used first.

```json
{"key":"webhook-test"}
```

```json
{"id":"k-..."}
```

- A token that is wrong or missing is `401` and nothing is sent.
- A body that is not JSON, is not an object, or names neither id nor key is `400`.
- A key or history id that is not stored is `404` and nothing is sent.
- A stored row with no text is `404` and nothing is sent.
- A stored row is found in `keeper:history`; the relay sends its stored text to the
  phone again with the same event kind and key.
- The relay adds a new history row with a new id, `replayed:true`, `key`, and
  `originalKey`. The old row stays in the list.
- A successful answer holds `ok:true`, `replayed:true`, `id`, `event`, `key`,
  `originalKey`, `pushed`, `status`, and `ts`. `pushed` is `sent` or `off` when no
  topic is set.
- If the replay push fails, the relay returns `503`, adds a pending item with
  `replayed:true`, and records a history row with `replayed:true` and
  `status:"pending"`.
- Replay sends the stored event now. It does not check the pause flag, dedupe, or the
  flood limit.

## Pause and resume

`POST /keeper/pause` takes one JSON object with a boolean `paused` field:

```json
{"paused":true}
```

```json
{"paused":false}
```

The flag is stored in KV under `keeper:paused` as JSON with `paused` and `ts`. It has
no TTL. A bad body is `400`. A KV read or write error is `503`. A damaged paused record
logs `store_damaged`; the route uses the raw text `"true"` as true and treats any other
damaged value as false.

While paused:

- A new `POST /keeper` event still checks the token, signature, dedupe, and flood limit.
- The event is saved to `keeper:pending` with `status:"held"` and `held:true`. It is
  not pushed to the phone. Its `nextAttemptAt` is `null`.
- The history row has `status:"held"` and `attempts:0`.
- The answer is `200` with `ok:true`, `paused:true`, `held:true`, `status:"held"`,
  `pushed:"held"`, `event`, `key`, `id`, and `ts`.
- The 5 minute cron does not push while the flag is set.

On resume with `{"paused":false}`:

- The relay reads `keeper:pending`, sets the flag to false, then pushes every held event
  to the phone in arrival order.
- Each successful push removes the item from pending and adds a history row with
  `status:"resumed"`, `resumed:true`, the original key, `originalId`, and `attempts`
  incremented by one (1 on the first try). The old `held` row stays in history.
- The answer holds `ok:true`, `paused:false`, `resumed` (count), `failed:0`, and `ts`.
- If a held push fails, the item stays in pending with `status:"held"` and `held:true`;
  its `attempts` increments and `lastError` is set. The route still sets `paused` to
  false, saves the remaining list, and returns `503` with `resumed` and `failed`.
- Pending items that were not held (ordinary retry items) remain in `keeper:pending`.
  After resume, the 5 minute cron handles them at their next due time.
- A damaged held item is kept and logs `resume_damaged`; it is not pushed.

## Delivery history

The relay keeps the newest 100 deliveries in KV under `keeper:history`. Each row can
hold:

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
| `originalId` | The original held row id on a resume row |

Older rows saved before the replay and pause change can lack `id`, `text`, `replayed`,
`resumed`, and `originalId`.

`GET /keeper/history` needs the same `KEEPER_TOKEN` as the other keeper routes. It
answers `{"ok":true,"count":N,"history":[...]}` with the newest row first. It answers
`401` for a bad or missing token, `405` for a method other than `GET`, and `503` if the
store cannot be read. A damaged history value logs `store_damaged` and is read as an
empty list.
