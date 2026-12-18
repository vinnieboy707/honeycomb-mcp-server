# Devices and workspaces

Who writes from where, and how we know.

## What I can see, and what I cannot

I cannot see your device. A message reaches me as text. It carries no model number, no
operating system, no network and no device id. So "which device is this" is not
something I can detect. It is something a device must say.

The rule below makes each device name itself. Then the system knows. Guessing is not
allowed, because a wrong guess in a report is a lie.

## The names

| Name | Device | Workspace on that device | Shares |
| --- | --- | --- | --- |
| `phone-a` | phone 1, Termux | `~/hb-relay` in Termux | KV mailbox, git |
| `phone-b` | phone 2, Termux | `~/hb-relay` in Termux | KV mailbox, git |
| `laptop` | the laptop | `~/hb-relay` | KV mailbox, git, wrangler |
| `cloud` | this workspace | `/workspace/chats/<chat id>` | git, Supabase, Drive, Docs |
| `relay-worker` | the Cloudflare Worker | none; it signs project loop copies only | Supabase through `relay-agent` |

One device, one workspace. Two devices never edit the same file at the same time. git
is the bus between them: pull before you work, push after.

## How a device says who it is

Every mailbox write can add one header:

```
X-Relay-Device: phone-a
```

The Worker reads the header on `/note`, `/reply`, `/alert`, and `/heartbeat`. The value
is lowercased, cut to 32 characters, and must match lowercase letters, digits, and
hyphens starting with a letter or digit. Any other value, or a missing header, becomes
`unknown` on those four routes. An alert raised inside a cron (`watchdog` or
`keeperCheck`) is stamped `worker` because no request header exists there.

The same name goes into `agent_events.agent` when the edge function writes a record,
and into `payload.device` of the `project_events` row when the project loop is on, so a
row in Supabase also says where it came from.

A note can also say which project it is about: `{"from":"chenzo","text":"...","project":"keeper"}`.
That name is stored on the message and goes into `payload.about_project` of the loop row.
It is a label, not a sender: the hub row is always written as project `relay`. A phone that
may send the same note twice adds `"key":"phone-a-<n>"`, and the hub keeps one row.

The keeper routes do not store `X-Relay-Device`. `src/core.js` logs the device field on
each core request log line; keeper routes write `keeper_webhook` log lines without a
device field.

## The Worker's own device (`relay-worker`)

`relay-agent` takes only calls signed by an approved device in `public.devices`. The Worker
is one such device, named `relay-worker`, so its project loop copies land. It is not a
person's device and it names no workspace: `X-Relay-Device` still says which phone or
laptop sent the message, in `payload.device` of the loop row.

- The key is Ed25519, made once on the laptop by `node scripts/worker-device.mjs enroll`,
  kept in `~/.chronos/relay-worker.key` (mode 600) and stored in Cloudflare as the Worker
  secret `RELAY_DEVICE_KEY`. Its public key is `RELAY_DEVICE_PUB`. The script never
  prints the key; `secret` only writes it into a pipe to `npx wrangler secret put`.
- Enrollment works like `chronos device enroll`: the release function stores the public
  key with a pairing code and status `pending`. The owner approves it in the portal,
  Devices, after checking the code. Until then every copy is refused 403 and counted.
- To stop it, revoke `relay-worker` in the portal: every copy is then refused 403. To
  replace the key, revoke the old device, move the old key file aside, enroll again and
  put the two secrets again.
- The key signs loop copies only. It is not a wallet key and cannot sign a transaction.
  An approved device can also use the release function's signed reads (status, latest,
  download), as any approved device can.

The steps, one line each, are in [README-PROJECT-LOOP.md](README-PROJECT-LOOP.md).

## Termux setup (each phone, once)

Termux is a terminal app for Android. It runs the same commands as the laptop.

```
pkg update -y && pkg install -y git nodejs
git clone https://github.com/vinnieboy707/honeycomb-mcp-server ~/hb-relay
cd ~/hb-relay/relay-worker
echo phone-a > .device          # phone-b on the other phone
export RELAY_TOKEN=...          # your secret; do not paste it in a chat
```

Then run the gate before any work, exactly as on the laptop:

```
sh scripts/gate.sh
```

The gate runs the syntax pass and twelve checks. A red check means stop.

`scripts/termux-setup.sh` does the first three steps for you. Run it with the device
name as the one argument:

```
sh scripts/termux-setup.sh phone-a
```

The script does not ask for the token. Set `RELAY_TOKEN` yourself, in the shell or in
`~/.bashrc`. A token in a script is a token in a file.

## The limits of a phone

- Termux has no `npx wrangler` deploy from a phone in this setup. The deploy stays on
  the laptop, one command, after the gate passes.
- A phone cannot run the daily cron. Cloudflare runs it.
- A phone is a reader and a writer of notes, not a keeper of keys.

## Global sync, in plain steps

1. `git pull` on the device before you work.
2. Run the gate. Red means stop.
3. Write. Add `X-Relay-Device`.
4. `git push`. Then compare the pushed file with the local one:
   `git hash-object <file>` must equal the blob sha that GitHub returns.
5. The next device pulls. The messages are already shared, because KV is one store.

That is the whole sync. No step is optional. A device that skips step 1 or step 4 is
out of sync, and out of sync is a defect, not a state.

## What is not built yet

- Phone push works only when `NTFY_TOPIC` is set as a Worker secret. With no valid
  topic the answer is `pushed:"off"` and the page still shows the alert when open.
- The live Worker is older than `main`. See `../docs/RELAY-LIVE-VS-MAIN.md` for the
  routes that are built but not live. `X-Relay-Device` is in `src/core.js` on `main`.
- `relay_devices` (see `supabase/sql/devices.sql`) was not applied in this pass. The
  Worker does not call Supabase directly; its only call is the signed loop copy to
  `relay-agent`.
