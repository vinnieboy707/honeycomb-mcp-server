---
name: ship-it
description: Run the gate, prove the bundle, deploy the Worker, change a cron trigger and push to GitHub. Use when deploying, when a check is red, when a schedule fires the wrong job, when you touch the cron constants, wrangler.toml or the contract wrangler block, or when someone asks "is it live". Use when the user only says "ship it" or "run it at night".
---

# Ship it

A red check means no deploy (POLICY R7). The order is fixed.

## 1. The gate, one command

```
sh scripts/gate.sh
```

It runs the syntax pass and twelve checks in order and stops on the first red. The
twelve checks by hand:

```
node test/fake-kv.test.mjs
node test/keeper.test.mjs
node test/relay-agent.test.mjs
node test/regression.test.mjs
node test/components.test.mjs
node test/trading.test.mjs
node test/docs.test.mjs
node test/quoter-preflight.test.mjs
node test/intent-gate.test.mjs
node skills/check.mjs
node test/intent-preflight.test.mjs
node test/main-vp-release.test.mjs
```

Read the exit code, not the last line. A failure prints WHY, FIX, ALT and DOC. Do not
weaken a check to pass a deploy.

## 2. The bundle, with no upload

Check the five deploy names first (SET or MISSING only, never a value), then run the dry run:

```
sh scripts/deploy-preflight.sh
npx --yes wrangler@4 deploy --dry-run
```

Read the binding list: `env.RELAY` and `env.AI`. Read the trigger list: three crons.
Nothing is uploaded, so a dry run is safe without a token.

## 3. The deploy

```
npx --yes wrangler@4 deploy --name honeycomb-relay
```

It needs `CLOUDFLARE_API_TOKEN` in the environment, never in a file and never in a
command line that is logged. From the repo root, one line with a placeholder is in
`docs/RELAY-LIVE-VS-MAIN.md`. Secrets are not in the repo; a deploy keeps the Worker
secrets already set in Cloudflare.

Then prove the live state, in two steps:

```
curl -s https://honeycomb-relay.chronos707.workers.dev/health
```

`{"ok":true}` proves the Worker answers. It does **not** prove the new code is live.
Prove the new code with a route only the newer build has: `GET /keeper/history` with no
token must answer `401`, not `404`.

One command does both probes and names the failure:

```
sh scripts/prove-live.sh
```

It exits 2 with `FAIL history: HTTP 404` when the old code is still live.

## 4. A cron change

Three crons share one handler, and `event.cron` picks the job:

```
const DAILY_CRON = "17 15 * * *";   // keeper check
const WATCH_CRON = "*/5 * * * *";   // heartbeat watchdog
const CANDLE_CRON = "7 * * * *";    // hourly candle, minute 7
```

An unknown string falls to the watchdog, so a typo is silent. A new cron needs, in one
commit:

1. A constant in `src/index.js`, named in `contract.json`.
2. One branch in `scheduled`, with the default explicit.
3. The trigger list in `wrangler.toml`.
4. The same list in the `wrangler` block of `contract.json`. The contract check fails
   when the two differ.
5. A line in `README.md`, a row in `COMPONENTS.md`, and a check in the behaviour test.

`17 15 * * *` is 15:17 UTC. Say UTC in every note.

## 5. The push to `main`

Use the GitHub REST recipe. It never force-pushes and never trusts the local `main`:

1. `GET /repos/vinnieboy707/honeycomb-mcp-server/git/ref/heads/main` to read the head.
2. `POST /git/blobs` for each file. Compare the answer sha with `git hash-object <file>`.
3. `POST /git/trees` with `base_tree` set to the head tree.
4. `POST /git/commits` with the parent and one sentence that says why.
5. `PATCH /git/refs/heads/main` with `force: false`.

Then read the remote file back and compare it byte for byte. A push is done when the
remote tree matches the local tree, not when the API answers 200.

## The traps

- A commit is not a deploy, and a deploy is not a commit. Say which one happened.
- A dry run that passes is not a live Worker. Never report "live" from a dry run.
- A secret pasted into a message, a file or a command is a leak. Ask for it in the
  settings page instead.
- The GitHub Actions number is a signal. It is not a lock on the manual deploy.
