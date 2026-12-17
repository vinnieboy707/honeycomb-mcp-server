# Mainnet readiness

The plain answer to "can this run against mainnet today, and what is left".

Scope: `relay-worker/` only. The keeper, the canon cells and the Supabase trading
tables are not in this workspace. This sheet does not clear them.

## Status at the docs pass on `2f8e6fa`

| Area | State | Evidence | Open step |
| --- | --- | --- | --- |
| Local Worker checks | GREEN | `sh relay-worker/scripts/gate.sh` exits 0 and runs the syntax pass plus twelve checks, including `test/quoter-preflight.test.mjs`, `test/intent-gate.test.mjs`, `test/intent-preflight.test.mjs`, and `test/main-vp-release.test.mjs`. Counts and read time are in `docs/PROOFS.md`. | Re-run before the next deploy. |
| Live route reachability | PARTIAL | Plain probes at `2026-12-17T06:45:22Z`: `/health` 200; 16 of 19 built method and path pairs answer with the expected 200 or 401; `GET /keeper/history`, `POST /keeper/replay`, and `POST /keeper/pause` return 404. See `docs/RELAY-LIVE-VS-MAIN.md`. | Deploy the current `main` with Chenzo's token. |
| Live behind-auth features | NOT CHECKED | HMAC, dedupe, 24 hour retention, 503 on failure, retries, history, replay, pause, and the pause flag act after the keeper token check. No token was used in this pass. | Run an authenticated smoke test after deploy. |
| Live phone push | NOT CHECKED | `POST /alert` and `POST /keeper` answer 401 without a token. With `NTFY_TOPIC` unset the code returns `pushed:"off"`. | Set `NTFY_TOPIC` and send one test alert. |
| Live daily mail | NOT CHECKED | With `RESEND_API_KEY` or a valid `REPORT_TO` missing, the code sends nothing. | Set both secrets, deploy, then call `POST /report`. |
| Live KV and AI bindings | NOT CHECKED | A real KV write and a real `/ai` call need `RELAY_TOKEN`. | Call them after deploy with the token in a header. |
| Supabase edge function and SQL | NOT CHECKED | The Worker does not call Supabase. The SQL and function are separate files. | Apply SQL and run `sh scripts/write-test.sh` separately. |
| No key, no sign, no send | GREEN | `test/regression.test.mjs` and `test/trading.test.mjs` scan both `src/index.js` and `src/core.js` for forbidden signing and sending text. | Keep the checks in the gate. |
| Frozen caps and documents | GREEN | `test/trading.test.mjs` and `test/regression.test.mjs` pass on the current tree. | Keep the checks in the gate. |
| Route, cron, KV key, config docs | GREEN | `test/docs.test.mjs` reads the source and `wrangler.toml` and checks the route, cron, KV key, config value, read time, and deploy command. | Update docs with any code change. |
| Backup of KV mailbox | RED | KV has no export in this repo. | Decide on a backup copy or export. |
| Rollback of the Worker | NOT CHECKED | Wrangler has a rollback command, but no rollback was run in this pass. | Record the current version and test rollback on request. |

## Deploy command (not run in this pass)

Run from the repo root with Chenzo's Cloudflare API token in place of `<token>`. Do not
put the token in a file, a commit, a log, or chat.

```
cd relay-worker && CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay
```

Then prove the live route set with no token:

```
sh scripts/prove-live.sh
```

It requires `/health` 200 and `/keeper/history` 401. A 404 on `/keeper/history` means
the older build is still live.

## The mainnet gate

Do not call the relay "mainnet ready" until all of these are true:

1. The gate is green on the pushed commit in the Actions tab.
2. Chenzo deploys the current `main` and `scripts/prove-live.sh` passes.
3. An authenticated smoke test proves HMAC, dedupe, push, mail, history, replay, pause,
   KV, and AI on the live Worker.
4. A red alert reaches the phone and a daily report reaches the inbox.
5. The Supabase function and SQL are applied and a real write returns `200`.
6. A backup and rollback step are recorded and tested.

## What this sheet does not cover

- The keeper wallet, its key, and its spending rules.
- The trading tables in Chronos, the Python part of the repo, and the `canon/` cells.
