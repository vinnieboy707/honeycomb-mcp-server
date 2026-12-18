# Honeycomb project loop

The hub of the project loop lives in the Chronos project: `project_events`, written only
through the function `loop_event_write` (chronos-console
`server/migrations/2026-12-14-project-loop.sql`). The relay joins it as project `relay`.
Contract change, 2026-12-15: `contract.json` gained six constants (`loop_*`,
`project_default`) and a `loop` row for this. No old fact changed.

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
both `RELAY_AGENT_URL` (an `https://` address) and `RELAY_TOKEN` are set. A good copy
costs no KV write. A failed one adds one to `loopfail:<day>`, which `/stats` shows under
`loop.failures`. The counter is a signal, not a ledger: two failures at the same moment
can count as one.

**Open since main moved `relay-agent` to device signatures.** The function now accepts
only a call signed by an approved device (`x-device-pub`, `x-chronos-ts`,
`x-chronos-sig`) and no longer reads `RELAY_TOKEN`. The Worker's copy still carries the
relay token, so today every copy is refused with 401 and counted as `http 401` under
`loopfail:<day>`. Nothing is written. The copy lands only once the Worker signs as an
approved device, which is a key decision for the owner, not built here.

## Switch it on (run on vdizzle, inside `relay-worker/`)

1. Deploy the function. `--no-verify-jwt` is needed: a device-signed call is not a Supabase JWT.
2. The function needs no secret of its own. Supabase gives it `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY`; a name that starts with `SUPABASE_` cannot be set.
3. Prove the function from your own shell with an approved device key:
   `sh scripts/write-test.sh` signs one call the way the door expects. A signed
   `project_events` call sent twice answers `"duplicate":true` the second time.
4. Give the Worker the address, then deploy it after the gate is clear with the command
   in Deploy in [README.md](README.md).
5. Prove the Worker side: send one note with the token in the header, then read `/stats`.
   `loop.on` must be `true` and `loop.failures` empty. Until the Worker signs as an
   approved device this step shows `http 401` failures (see above). To switch the loop off, run the
   delete command below.

```
npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt
sh scripts/write-test.sh
npx wrangler secret put RELAY_AGENT_URL
npx wrangler secret delete RELAY_AGENT_URL
```

The value for `RELAY_AGENT_URL` is `https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent`.
