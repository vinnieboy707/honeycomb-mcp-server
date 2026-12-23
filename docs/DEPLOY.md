# Deploy honeycomb-relay and prove GET /errors (with POST /errors built on main)

One step. The script reads these names from the environment only: `CLOUDFLARE_API_TOKEN`
and `CLOUDFLARE_ACCOUNT_ID` (project Secrets) and `RELAY_TOKEN` (the Worker secret value).
It refuses with exit 1 and a plain message if any name is missing. It never prints a
secret and never echoes the token in a command line.

The script is `relay-worker/scripts/deploy-and-prove.sh`. It runs the local all-route
proof first (`relay-worker/scripts/prove-all-routes.sh`); if that proof fails it prints
`FAIL pre-deploy proof: prove-all-routes.sh failed; no deploy ran.` and exits 1. When the
proof passes it deploys the Worker with the pinned `wrangler@4`, then proves `GET /errors`
live: no token must answer 401, a wrong token must answer 401, and the real `RELAY_TOKEN`
must answer 200. Any other answer prints a `FAIL` line and exits 1.

The new write door `POST /errors` (m290) is on main in `relay-worker/src/index.js`. It
uses the same `RELAY_TOKEN` bearer guard, validates `project`, `kind`, `severity`,
`subject`, `detail` and `source`, caps the body at 16384 bytes, writes one row to
`public.error_log`, and answers `201 {ok:true,id}` or `502` with the reason. It is not
live yet. After deploy, `POST /errors` with no token must answer 401.

## Step right before the deploy: prove all routes locally

Run this command from the repo root first. It is the step right before the deploy,
and it must exit 0:

```
sh relay-worker/scripts/prove-all-routes.sh
```

It starts the real Worker with `wrangler dev --local` and dummy bindings, uses a
local fake Supabase over HTTPS with dummy strings only, reads every route the Worker
serves, and checks all of them. It prints how many routes were checked against how
many exist. Any failed route or uncovered route prints a clear line naming it and
exits non-zero. It stops the local Worker on exit. If it exits non-zero, do not
deploy. The gate also runs this command as a step.

## The one-line command for Chenzo

```
sh relay-worker/scripts/deploy-and-prove.sh
```

No secret goes on the command line. Set the three names in the environment first (or in
Freebuff project Secrets), then paste the line above from the repo root.

## Preflight before the deploy (m319)

Run this command from the repo root before a deploy:

```
sh relay-worker/scripts/deploy-preflight.sh
```

It reads these five names from the environment by name only and prints `SET` or
`MISSING` for each: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `RELAY_TOKEN`,
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. It never prints a value, not even a
shortened or masked one. When `CLOUDFLARE_API_TOKEN` is present it runs
`wrangler deploy --dry-run` and reports the exit code and the last lines. A dry run
uploads nothing. When any name is missing the script exits 1 and the FAIL line names
the first missing variable in that order. A failed dry-run also exits 1 and names its
exit code. `test/deploy-secret-preflight-guard.test.mjs` proves the script offline
with dummy values and a stub wrangler; `RELAY_PREFLIGHT_WRANGLER` is a test-only
name, unset in production.

## Prove again later without deploying

```
sh relay-worker/scripts/deploy-and-prove.sh --dry-run
```

`--dry-run` runs the three live checks only. It needs the same three names in the
environment because it still sends `RELAY_TOKEN` to `GET /errors`. It does not run the
local all-route proof and does not run `wrangler`, so it never deploys.

For tests only, `RELAY_TEST_DEPLOY=1` prints a stub deploy line instead of running
`wrangler`, and `RELAY_PROVE_ALL_ROUTES` names another prove-all-routes script. Leave
both unset in production; defaults do not change.

## Red path

If `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` or `RELAY_TOKEN` is unset, the script
prints `missing required environment name(s): ...` and exits 1 before any deploy or check.

## Waiting on Chenzo's secrets

The deploy is still waiting on Chenzo's secrets. `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `RELAY_TOKEN`, `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are not set in the workspace, so the deploy did not run
and the live Worker still answers 404 on `/errors`. No real secret was read or used,
and no live Supabase write was made. Set the two Cloudflare names in project Secrets
and the three Worker names in the Worker env, then run the one-line command above.


## Error reporting (m292)

`relay-worker/src/report.js` exports `reportError(err, context)`. Every Worker
catch block calls it after its local log line, so a failure can reach
`public.error_log` through the relay's own `POST /errors` route with the
`RELAY_TOKEN` bearer and a hard 2000 ms timeout. It returns true only when that
route answers 201. On any other answer, timeout or network error it prints one
loud line to stderr naming the reason and the route, and returns false.

This reporting goes live only after the deploy. Until then the live Worker does
not have the new route, so the call answers 404 or another non-201 answer,
`reportError` returns false and prints the loud line, and the rows stay local in
the log only. No row is claimed to have landed unless `POST /errors` answered
201. Deploy still waits on Chenzo's secrets (`CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `RELAY_TOKEN`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`). No deploy ran in m292 and no live Supabase write
was made.

## Environment variable name canon (m338)

`config/env-names.txt` is the one canonical list of every environment variable
name read anywhere in this repository: code, tests, workflows, `wrangler.toml`,
Dockerfile, docker-compose.yml, systemd units, SQL seed files, manifests, docs,
CHANGELOG, handoff records and archives. It holds names only, never a value.
`tests/test_env_canon.py` fails when any scanned file reads a name that is not
on the list, when a listed name is no longer read, or when this block or the
block in `relay-worker/README.md` disagrees with `config/env-names.txt`. The Worker bindings
`RELAY` and `AI` are not environment names; they live in `relay-worker/wrangler.toml`.
`HONEYCOMB_TOKEN_<CELL>` is the one family: one token per cell, built as
`HONEYCOMB_TOKEN_` plus the normalized cell name (for example
`HONEYCOMB_TOKEN_CELL_BASE_EXEC`).

<!-- env-name-canon:start -->
```
AIRTABLE_API_KEY
ARB_MAX_GAS_PRICE_WEI
ARB_MIN_PROFIT_WEI
ARB_RPC_URL
BRAVE_API_KEY
BROWSERBASE_API_KEY
BROWSERBASE_PROJECT_ID
CF_ACCOUNT_ID
CHRONOS_DEVICE_KEY
CHRONOS_RELEASE_BASE
CLAUDE_PROJECT_DIR
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_ACC_ID
CLOUDFLARE_API_TOKEN
CLOUDFLARE_TOKEN
DRPC_KEYS_TOKEN
DRPC_NODECORE_OWNER_ID
DRPC_NODECORE_TOKEN
DRPC_STATISTICS_TOKEN
E2B_API_KEY
EXA_API_KEY
FAKE_CERT
FAKE_KEY
FAKE_PORT
FIGMA_API_KEY
FIRECRAWL_API_KEY
GDRIVE_CREDENTIALS_PATH
GITHUB_OWNER
GITHUB_PERSONAL_ACCESS_TOKEN
GITHUB_REPO
GITHUB_TOKEN
GITLAB_PERSONAL_ACCESS_TOKEN
GIT_AUTHOR_EMAIL
GIT_AUTHOR_NAME
GIT_COMMITTER_EMAIL
GIT_COMMITTER_NAME
GIT_DIR
GIT_INDEX_FILE
GIT_TERMINAL_PROMPT
GOOGLE_MAPS_API_KEY
GRAFANA_API_KEY
GRAFANA_URL
HANDOFF_AGENT
HANDOFF_DEVICE
HANDOFF_ROOT
HOME
HONEYCOMB_BRANCH
HONEYCOMB_CELL_LOG_DB
HONEYCOMB_COUNCIL_CELLS
HONEYCOMB_DIR
HONEYCOMB_ENV_FILE
HONEYCOMB_HOST
HONEYCOMB_PORT
HONEYCOMB_RATE_LIMIT
HONEYCOMB_RATE_WINDOW
HONEYCOMB_REPO
HONEYCOMB_SECRETS_MASTER_KEY
HONEYCOMB_SECRET_AUDIT_DB
HONEYCOMB_TOKEN_<CELL>
HONEYCOMB_URL
HONEYCOMB_VAULT
KEEPER_DRY_RUN
KEEPER_HMAC_SECRET
KEEPER_MAX_GAS_PRICE_WEI
KEEPER_MIN_PROFIT_WEI
KEEPER_TOKEN
KEEPER_WEBHOOK_TOKEN
KEEPER_WEBHOOK_URL
LOGNAME
MAIN_VP_RELEASE_FILE
MAIN_VP_RELEASE_JSON
NEON_API_KEY
NEXT_PUBLIC_SUPABASE_URL
NODE_TEST_CONTEXT
NOTION_API_KEY
NTFY_TOPIC
PATH
PIP_DISABLE_PIP_VERSION_CHECK
PIP_NO_CACHE_DIR
POSTGRES_URL
PYTHONDONTWRITEBYTECODE
PYTHONIOENCODING
PYTHONUNBUFFERED
RELAY_AGENT_URL
RELAY_DEVICE_KEY
RELAY_DEVICE_PUB
RELAY_PREFLIGHT_WRANGLER
RELAY_PROVE_ALL_ROUTES
RELAY_TEST_DEPLOY
RELAY_TOKEN
RELAY_URL
RELAY_WORKER_DEVICE_KEY
REPORT_FROM
REPORT_TO
RESEND_API_KEY
SENTRY_ACCESS_TOKEN
SERVICE_ROLE_KEY
SLACK_BOT_TOKEN
SLACK_TEAM_ID
SOL_COMPUTE_UNIT_PRICE
SOL_MIN_LAMPORTS
SSL_CERT_FILE
STRIPE_SECRET_KEY
STUB_ARGS_FILE
SUPABASE_ACCESS_TOKEN
SUPABASE_ANON_KEY
SUPABASE_KEY
SUPABASE_PROJECT_REF
SUPABASE_SECRET_KEY
SUPABASE_SERVICE_KEY
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_URL
TMPDIR
USER
```
<!-- env-name-canon:end -->
