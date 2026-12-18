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
