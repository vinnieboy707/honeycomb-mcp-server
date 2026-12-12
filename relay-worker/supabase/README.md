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

All of that is written by the Worker through this function, with the token. The
Worker needs two secrets of its own: `SUPABASE_URL` and `RELAY_TOKEN` (the token it
already has).
