# Relay to Chronos (Supabase)

The relay sits on Cloudflare. The records live in Supabase project **Chronos**
(`cgahfflzotplqsanetbb`). This folder holds the one piece of code that bridges them:
the edge function `relay-agent`.

## Why a function and not a key in the Worker

The Worker must not hold a service role key. The edge function holds the Supabase
key and writes only the columns listed below. Every call must be signed by an
approved device: Ed25519 over `${ts}.${body}` with headers `x-device-pub`,
`x-chronos-ts`, `x-chronos-sig`, inside a 60-second window. The device must exist
in `public.devices` with status `approved`. There is no shared secret: a missing,
bad, stale, unknown, pending or revoked device signature is refused and writes
nothing. If a device key leaks, revoke that device in the portal.

## Tables it writes (they already exist - nothing new is created)

| Table | Columns this function may write |
| --- | --- |
| `agent_events` | `agent`, `severity`, `source`, `message`, `action`, `outcome`, `detail` |
| `ai_findings` | `rule`, `table_name`, `severity`, `message`, `proposal_key`, `proposal_value` |
| `reports` | `day`, `kind`, `title`, `body`, `critical` (`kind` is `daily-report`, `alert`, `build-request`, `audit` or `handoff`) |
| `heartbeats` | `service`, `mode`, `version`, `detail` (upsert on `service`) |
| `watchdog_state` | `service`, `down`, `since` (upsert on `service`) |

`ts`, `at` and `status` are set by the database: the timestamp by its default, the
finding status to `open`. Only the owner can approve or reject a finding, so this
function can never decide one.

It does not touch `executions`, `approvals`, `payouts`, `route_stats` or any trading
table. It never signs anything.

## The project loop door (`project_events`)

One more write, not a table insert. `{table:"project_events", rows}` (1 to 50 rows)
sends each row through the function `loop_event_write` of the project loop
(chronos-console `server/migrations/2026-12-14-project-loop.sql`), with
`POST /rest/v1/rpc/loop_event_write`:

| Argument | Comes from |
| --- | --- |
| `p_project` | always `relay`, never the caller |
| `p_mode` | always `live`, never the caller |
| `p_kind` | the row, one of `heartbeat`, `owner_note`, `owner_reply`, `alert`, `status` |
| `p_severity` | the row, one of `debug`, `info`, `warn`, `error`, `fatal`; default `info` |
| `p_subject` | the row, at most 200 characters; default empty |
| `p_payload` | the row, an object of at most 8000 characters as JSON; default `{}` |
| `p_correlation_id` | the row, a uuid, or null |
| `p_idempotency_key` | the row, required, 1 to 128 characters |

A row that fails a check here is not sent; its result is `{ok:false,code:"bad_row",why}`.
The answer is `{"ok":true,"table":"project_events","project":"relay","mode":"live","results":[...]}`,
one result per row, in order: the door's own `{ok,id,duplicate}` or `{ok:false,code}`,
`rpc_error` with the HTTP status, or `rpc_unreachable`. The same key twice is one row.
The migration grants `loop_event_write` to `service_role` only, which is the key this
function holds.

## Call it

```
POST https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent
content-type: application/json
x-device-pub: <base64 SPKI Ed25519 public key of an approved device>
x-chronos-ts: <13-digit epoch milliseconds>
x-chronos-sig: <base64 Ed25519 signature over "<ts>.<exact body text>">

{"table":"agent_events","rows":[{"agent":"cloudflare-ai","severity":"warn","source":"relay/daily","message":"operator balance under 0.0002 ETH"}]}
```

Answer: `{"ok":true,"table":"agent_events","written":1,"rows":[...]}`.

Errors: `401` stale, missing or bad signature, `403` unknown, pending or revoked
device, `400` bad table or row, `422` the database refused the write (the message
says why), `503` the Supabase env is missing or the device lookup failed.

## Deploy the function

Run on vdizzle, inside `relay-worker/`:

```
npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt
```

`--no-verify-jwt` is needed on every deploy: a device-signed call carries no Supabase
JWT, so without it the platform answers 401 before the function runs.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase. Do not copy
them anywhere else. The old `RELAY_TOKEN` secret is no longer read by this function.
The function refuses every call when it cannot read `public.devices`, and writes
nothing.

## What the relay does with it

- The daily keeper check writes one `agent_events` row, one `reports` row of kind
  `daily-report`, and a `heartbeats` row with `service = "relay"`.
- An alert writes an `agent_events` row with `severity = "alert"`.
- The AI review writes one `ai_findings` row with `status = "open"` when it proposes a
  change, plus one `agent_events` row that says what it looked at.

Every call is signed by an approved device, with no shared token. To test the write
path from a machine with an approved device key (`~/.chronos/device.key`, or
`CHRONOS_DEVICE_KEY`), run `sh scripts/write-test.sh`. It signs the request with
that device's Ed25519 key and writes one `agent_events` row.

The project loop door is built: `{table:"project_events", rows}` goes row by row
through `loop_event_write` as project `relay`, mode `live`, behind the same device
signature. The relay Worker signs its copies as its own device `relay-worker` (see
../README-PROJECT-LOOP.md); they land once the owner approves that device and sets its
secrets. The other three writes above are planned, not built.
