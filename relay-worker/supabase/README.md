# Relay to Chronos (Supabase)

The relay sits on Cloudflare. The records live in Supabase project **Chronos**
(`cgahfflzotplqsanetbb`). This folder holds the one piece of code that bridges them:
the edge function `relay-agent`.

## Why a function and not a key in the Worker

The Worker must not hold a service role key. It holds one shared token, the same
`RELAY_TOKEN` it already uses. The edge function holds the Supabase key and writes
only the columns listed below. If the Worker leaks, the attacker gets one narrow
path with a token you can rotate, not the database.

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
authorization: Bearer <RELAY_TOKEN>
content-type: application/json

{"table":"agent_events","rows":[{"agent":"cloudflare-ai","severity":"warn","source":"relay/daily","message":"operator balance under 0.0002 ETH"}]}
```

Answer: `{"ok":true,"table":"agent_events","written":1,"rows":[...]}`.

Errors: `401` wrong token, `400` bad table or row, `422` the database refused the
write (the message says why), `503` a secret is missing.

## Deploy the function

Run on vdizzle, inside `relay-worker/`:

```
npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt
```

`--no-verify-jwt` is needed on every deploy: the relay token is not a Supabase JWT, so
without it the platform answers 401 before the function runs.

Then set the one secret it needs, in the Supabase dashboard under Project Settings ->
Edge Functions -> Secrets, or with the CLI:

```
npx supabase secrets set RELAY_TOKEN=<the same value as the Worker secret> --project-ref cgahfflzotplqsanetbb
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase. Do not copy
them anywhere else.

Until `RELAY_TOKEN` is set, the function answers `503` and writes nothing.

## What the relay does with it

- The daily keeper check writes one `agent_events` row, one `reports` row of kind
  `daily-report`, and a `heartbeats` row with `service = "relay"`.
- An alert writes an `agent_events` row with `severity = "alert"`.
- The AI review writes one `ai_findings` row with `status = "open"` when it proposes a
  change, plus one `agent_events` row that says what it looked at.

Those three are planned, not built: the Worker does not write them yet.

What is built is the project loop: a note from chenzo, a reply, a stored alert and a
heartbeat each go to `project_events` through this function (see ../README.md,
"Project loop"). The Worker needs one secret for it, `RELAY_AGENT_URL`, plus the
`RELAY_TOKEN` it already has. It holds no Supabase key.
