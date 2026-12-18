# Honeycomb project loop

The hub of the project loop lives in the Chronos project: `project_events`, written only
through the function `loop_event_write` (chronos-console
`server/migrations/2026-12-14-project-loop.sql`). The relay joins it as project `relay`.
Contract change, 2026-12-15: `contract.json` gained six constants (`loop_*`,
`project_default`) and a `loop` row for this. No old fact changed.
Contract change, 2026-12-18: the constant `loop_device_sig` and the `loop.auth` field
record that the Worker signs each copy as device `relay-worker`; the `why` of
`token_env` and `no_private_key` now say that `relay-agent` no longer reads the token and
that the Worker's one key is the loop device key, never a wallet key. POLICY R3, R4 and
R12 say the same.

After the Worker stores a message, it sends one copy to `relay-agent` as
`{table:"project_events", rows:[row]}`:

| Route | Kind | Severity | Idempotency key |
| --- | --- | --- | --- |
| `POST /note` from `chenzo` | `owner_note` | `info` | the `key` sent, or `note:<message id>` |
| `POST /reply` | `owner_reply` | `info` | `reply:<message id>` |
| `POST /alert`, not deduped | `alert` | `alert`=`error`, `warn`=`warn`, `info`=`info` | `alert:<message id>` |
| `POST /heartbeat` | `heartbeat` | `info` | `beat:<device>:<ts>` |

The subject is the text cut to 200 characters. The payload holds the message id, the
sender, the device, the project the note is about (`about_project`) and the text. A note
from buffy, an alert the cron raises and the daily records are not copied.

The function writes each row through `loop_event_write` with project `relay` and mode
`live`, whatever the row says, and only the kinds `heartbeat`, `owner_note`,
`owner_reply`, `alert` and `status`. The idempotency key is required, so a retry is one
row. It answers one result per row: `{ok:true,id,duplicate}`, or `{ok:false,code}` with
`bad_row` (and `why`), `rpc_error`, `rpc_unreachable`, or the door's own code.

The copy is fire and forget: it runs under `ctx.waitUntil` after the answer is built,
gives up after 3 seconds, and never changes the status of the request. It is off unless
`RELAY_AGENT_URL` (an `https://` address), `RELAY_DEVICE_KEY` and `RELAY_DEVICE_PUB` are
all set. A good copy
costs no KV write. A failed one adds one to `loopfail:<day>`, which `/stats` shows under
`loop.failures`. The counter is a signal, not a ledger: two failures at the same moment
can count as one.

## How the Worker signs

`relay-agent` accepts only a call signed by an approved device. The Worker is its own
device, named `relay-worker`. For each copy it signs `${ts}.${body}` with Ed25519 over
the exact body text it sends, and sends `x-device-pub` (`RELAY_DEVICE_PUB`),
`x-chronos-ts` (13-digit epoch milliseconds) and `x-chronos-sig` (base64), with no relay
token: `signLoopBody` in `src/core-base.js`, through Web Crypto. The key is imported once
per isolate, non-extractable, and checked once against `RELAY_DEVICE_PUB`, so a mismatched
pair is counted as `device key mismatch` instead of earning 401s. The function checks the
signature, the 60-second window and `public.devices.status = 'approved'`; nothing in its
check changed. A pending, unknown or revoked device answers 403 and is counted as
`http 403`. To stop the copies at once, revoke `relay-worker` in the portal.

The device is made once by `scripts/worker-device.mjs` on the owner's machine. It writes
the key to `~/.chronos/relay-worker.key` (mode 600, never overwritten), never prints it,
and enrolls it with the release function the way `chronos device enroll` does. `secret`
writes the key only into a pipe and refuses a terminal. An approved device can also use
the release function's other signed operations (status, latest, download), as every
approved device can.

## Switch it on (run on vdizzle, inside `relay-worker/`, one line each)

1. Deploy the function. `--no-verify-jwt` is needed: a device-signed call is not a Supabase JWT.
   The function needs no secret of its own; Supabase gives it `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY`.
2. Make and enroll the Worker's device. It prints the public key, the pairing code and
   these steps; the key is never printed.
3. Approve `relay-worker` in the portal, Devices, after checking the pairing code matches.
4. Check it reads `status approved`.
5. Store the key, the public key and the address as Worker secrets.
6. Run the gate, then deploy the Worker with the command in Deploy in [README.md](README.md).
7. Prove it: send one note from chenzo with the token in the header, then read `/stats`.
   `loop.on` must be `true` and `loop.failures` empty, and the hub has one
   `project_events` row with project `relay`, kind `owner_note`. `sh scripts/write-test.sh`
   still proves the function alone from the owner's own approved device.

```
npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt
node scripts/worker-device.mjs enroll
node scripts/worker-device.mjs status
node scripts/worker-device.mjs secret | npx wrangler secret put RELAY_DEVICE_KEY
node scripts/worker-device.mjs pub | npx wrangler secret put RELAY_DEVICE_PUB
echo https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent | npx wrangler secret put RELAY_AGENT_URL
sh scripts/gate.sh
```

To switch the loop off, run `npx wrangler secret delete RELAY_AGENT_URL`, or revoke the
device in the portal.

`test/relay-loop.test.mjs` runs the real enroll script against a fake release function,
the real Worker signing and the real `relay-agent` verifying, with only the database
(the door, `public.devices` and the release function) faked. No test reaches Supabase.
