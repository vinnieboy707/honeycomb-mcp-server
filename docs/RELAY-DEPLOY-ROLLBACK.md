# Relay deploy and rollback

Order for a `relay-worker` deploy from `main`. No deploy, rollback, or KV backup
ran here; no token or secret was used.

`honeycomb-relay` | Account `9507f0895055433a6cff3200026759ea` | KV `2974d33f0a2046e7b26d4fc2d3991939`
URL `https://honeycomb-relay.chronos707.workers.dev` | Main `2149bd528b22bfdd6c35c5e30ac38bdb794227e5` | UTC `2026-12-17T23:19:46Z`

## 1. Gate red line

From repo root: `sh relay-worker/scripts/gate.sh`

Red line: do not deploy if the gate fails. Exit code must be `0` and the last
line must say `gate clear`. A red check means no deploy. It includes
`node relay-worker/test/rollback-doc.test.mjs`, which fails if the
`## Relay deploy and rollback` section in `docs/INDEX.md` is gone.

## 2. Secrets and token scope

Secrets live in Cloudflare; a deploy keeps existing Worker secrets. Required:
`RELAY_TOKEN` (core routes answer 401 if missing) and `KEEPER_TOKEN` (keeper
routes answer 401 if missing). Optional: `KEEPER_HMAC_SECRET`. `CLOUDFLARE_API_TOKEN` is deploy only. Never
put a secret value in a file, commit, log, or chat.

Use a dedicated Account token scoped to Specified Workers -> `honeycomb-relay`
-> Editor (deploy, rollback, list; no delete). Permissions: Account ->
Workers Scripts: Edit; Workers KV Storage: Edit (or Read for backup); Account
Settings: Read only if `CLOUDFLARE_ACCOUNT_ID` is unset. Not tested live.

## 3. Record version and back up KV

Record the 100% version (rollback target) and back up KV outside the repo.
Never commit the backup or paste a value.

```
cd relay-worker
npx --yes wrangler@4 deployments list --name honeycomb-relay
mkdir -p "$HOME/honeycomb-kv-backup"
chmod 700 "$HOME/honeycomb-kv-backup"
npx --yes wrangler@4 kv key list --namespace-id 2974d33f0a2046e7b26d4fc2d3991939 --remote > "$HOME/honeycomb-kv-backup/keys.json"
npx --yes wrangler@4 kv key get "<key>" --namespace-id 2974d33f0a2046e7b26d4fc2d3991939 --remote --text > "$HOME/honeycomb-kv-backup/<file>"
```

Repeat `kv key get` per key; quote colon keys. Local loop; not run or verified.

## 4. Deploy command

Run only after the gate passes, with `CLOUDFLARE_API_TOKEN` set.

```
cd relay-worker && CLOUDFLARE_ACCOUNT_ID=9507f0895055433a6cff3200026759ea CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_TOKEN" npx --yes wrangler@4 deploy --name honeycomb-relay
```

Deploy replaces bindings and crons from `wrangler.toml`; undeclared live
bindings are removed. Secrets stay.
After deploy run `sh relay-worker/scripts/prove-live.sh`: `/health` 200
`{"ok":true}` and `/keeper/history` 401 with no token (not 404).

## 5. Rollback

Rollback deploys the chosen version at 100% traffic. It does not change
bindings, secrets, or KV data. Only the last 100 versions can be
rolled back (30-day retention). Refused if the target KV namespace is missing.

```
cd relay-worker
npx --yes wrangler@4 deployments list --name honeycomb-relay
npx --yes wrangler@4 rollback <VERSION_ID> --name honeycomb-relay --message "rollback honeycomb-relay" --yes
```

After rollback, check with no token: `/health` must be 200 `{"ok":true}`.
`/keeper/history` must be 401 on a version with that route; the current old live
build returns 404, which is expected.

## Sources

Repo and Wrangler v4 docs; flags checked with `--help`.
Not verified in this pass: deploy, rollback, KV backup, live token scope,
rollback limit.
