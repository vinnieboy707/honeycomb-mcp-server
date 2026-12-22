# Relay live Worker versus `main`

This file records what the live Worker answers with plain HTTP requests and no token,
compared with the code on `main` at `2f8e6fa`. No token, key, or secret was used.

- Live base URL: `https://honeycomb-relay.chronos707.workers.dev`
- Main tree read: `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c`
- Read time (UTC): `2026-12-17T06:45:22Z`
- Method: plain `GET` and `POST` requests with no token and no secrets; `POST` bodies
  were `{}` and every POST was refused before any write. Read-only check.

Token split (m256): `/keeper*` routes read `KEEPER_TOKEN`; `/note`, `/reply`, `/alert`,
`/heartbeat`, `/notes`, `/latest`, `/stats`, `/candles`, `/ai`, `/ai/models`, `/embed`,
`/report` and `/errors` read `RELAY_TOKEN`. Source: deployed Worker version `dd2004f1`
environment names (`KEEPER_TOKEN`, `RELAY_TOKEN`, `KEEPER_HMAC_SECRET` only), live
state report; read time: 2026-12-21 15:17 PT.

## Live routes now (16 of 19 built method and path pairs)

| Route | Built answer with no token | Live answer at the read time | State |
| --- | --- | --- | --- |
| `GET /health` | 200 `{ok:true}` | 200 `{ok:true}` | live |
| `GET /` | 401 | 401 | live |
| `POST /note` | 401 | 401 | live |
| `POST /reply` | 401 | 401 | live |
| `POST /alert` | 401 | 401 | live |
| `POST /heartbeat` | 401 | 401 | live |
| `GET /notes` | 401 | 401 | live |
| `GET /latest` | 401 | 401 | live |
| `GET /stats` | 401 | 401 | live |
| `POST /report` | 401 | 401 | live |
| `GET /candles` | 401 | 401 | live |
| `GET /ai/models` | 401 | 401 | live |
| `POST /ai` | 401 | 401 | live |
| `POST /embed` | 401 | 401 | live |
| `GET /keeper` | 401 | 401 | live |
| `POST /keeper` | 401 | 401 | live |

The live Worker also returned 404 `{ok:false,error:"not found"}` for unknown paths such
as `/unknown-path`, `/keeper/events`, and `/webhook`.

## Built on main but not live (3 routes)

These routes return 404 on the live Worker. They exist in `relay-worker/src/index.js` on
`main`. Built with no token they return 401 through the keeper token check.

| Route | Built answer with no token | Live answer at the read time | State |
| --- | --- | --- | --- |
| `GET /keeper/history` | 401 | 404 | built, not live |
| `POST /keeper/replay` | 401 | 404 | built, not live |
| `POST /keeper/pause` | 401 | 404 | built, not live |

Not observable from outside without a token: HMAC signature checks (`KEEPER_HMAC_SECRET`),
24 hour dedupe, 503 on store or push failure, retry on the 5 minute cron, and the pause
flag all run after the keeper token check. The missing history, replay, and pause routes
show that the live build is older than route-adding commit `6fd3c17`. A token-based smoke
test is needed to prove the behind-auth features on the live build after deploy.

## Built on main, not yet live: GET /errors and POST /errors (m262, m290)

Read time: 2026-12-21 19:03:49 PST (2026-12-22T03:03:49Z). Source: terminal run
`curl https://honeycomb-relay.chronos707.workers.dev/errors?since=2026-12-21T00:00:00Z`
and `relay-worker/src/index.js`.

`GET /errors?since=<ISO timestamp>` is in `relay-worker/src/index.js` on main. It
needs `RELAY_TOKEN` in the Bearer header and reads `public.error_log` rows newer than
`since`, newest first, with a `public.cell_log` fallback only when `error_log` is
missing. It needs Worker secrets `SUPABASE_URL` and a Supabase service key.

`POST /errors` is built on main in `relay-worker/src/index.js` (m290). It takes the
same `RELAY_TOKEN` bearer, validates the six required error fields, caps the body at
16384 bytes, writes one row to `public.error_log` with the same Supabase key, and
answers 201 with the row id or 502 with the reason. No deploy ran and no live
Supabase write was made in m290.

| Route | Built answer with no token | Live answer at the read time | State |
| --- | --- | --- | --- |
| `GET /errors` | 401 | 404 | built on main, not live |
| `POST /errors` | 401 | 404 | built on main, not live |

## Built code that is on main

`src/index.js` wraps `src/core.js`. Built on main: the 14 core routes, the five
keeper route method pairs above, `GET /errors` and `POST /errors`, optional HMAC, 24 hour dedupe, 60 events per hour
flood limit, 503 on store or push failure, pending retry with waits of about 1, 5, 30,
and 120 minutes, 100 row delivery history, replay, and pause with held and resumed
delivery. Three crons are configured: `17 15 * * *`, `*/5 * * * *`, and `7 * * * *`.
See `relay-worker/README.md` for the full route, cron, KV key, and configuration tables.

## One-line deploy command (not run in this pass)

Run from the repo root with Chenzo's Cloudflare API token in place of `<token>`. Do not
put the token in this file, a commit, a log, or chat.

```
cd relay-worker && CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay
```

After deploy, `sh relay-worker/scripts/prove-live.sh` checks `/health` 200 and
`/keeper/history` 401 with no token. A 404 there means the old build is still live.

## m268 deploy-readiness check

Read time: 2026-12-22 01:05 PST (2026-12-22T09:05Z). Source: `relay-worker/src/index.js`,
`relay-worker/test/errors-route.test.mjs`, `relay-worker/scripts/gate.sh`.

`GET /errors` is wired in `relay-worker/src/index.js` and checks `RELAY_TOKEN` only.
It reads `public.error_log` (fallback `public.cell_log`) with GET only; it does not
write any row. The test fails when the route is removed or the auth check is loosened.
The short deploy steps and exact secret names are in `relay-worker/README.md` under
"Deploy steps for GET /errors (m268)". This check did not deploy anything; the live
Worker still answered 404 on `/errors` at the last read time.


## m280 local guard proof

Read time: 2026-12-22 05:17 PST (2026-12-22T13:17Z). Source: `relay-worker/test/errors-route-guard.test.mjs`,
`relay-worker/scripts/gate.sh`, and `curl https://honeycomb-relay.chronos707.workers.dev/errors?since=2026-12-22T00:00:00Z`.

`GET /errors` was proven locally with the repo harness and dummy strings for `RELAY_TOKEN`,
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: no token answers 401, a wrong token answers 401,
and the correct dummy token reaches the dummy Supabase URL and answers 502 with the upstream
error in the body (`unreachable: fetch failed`). No real secret was used and no deploy ran.

| Route | Live answer at the read time | State |
| --- | --- | --- |
| `GET /errors` | 404 `{"ok":false,"error":"not found"}` | built on main, not live |

The one remaining step is for Chenzo to set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
in project Secrets and `RELAY_TOKEN`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as Worker
secrets, then run the deploy command below and prove `/errors` live with 401, 401, then 200.
Deploy still waits on Chenzo's secrets: none of those five names is set in the workspace.
`POST /errors` (m290) is on main and not live; no live Supabase write was made.
