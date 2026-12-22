# Deploy honeycomb-relay and prove GET /errors

One step. The script reads these names from the environment only: `CLOUDFLARE_API_TOKEN`
and `CLOUDFLARE_ACCOUNT_ID` (project Secrets) and `RELAY_TOKEN` (the Worker secret value).
It refuses with exit 1 and a plain message if any name is missing. It never prints a
secret and never echoes the token in a command line.

The script is `relay-worker/scripts/deploy-and-prove.sh`. It deploys the Worker with the
pinned `wrangler@4`, then proves `GET /errors` live: no token must answer 401, a wrong
token must answer 401, and the real `RELAY_TOKEN` must answer 200. Any other answer prints
a `FAIL` line and exits 1.

## The one-line command for Chenzo

```
sh relay-worker/scripts/deploy-and-prove.sh
```

No secret goes on the command line. Set the three names in the environment first (or in
Freebuff project Secrets), then paste the line above from the repo root.

## Prove again later without deploying

```
sh relay-worker/scripts/deploy-and-prove.sh --dry-run
```

`--dry-run` runs the three live checks only. It needs the same three names in the
environment because it still sends `RELAY_TOKEN` to `GET /errors`. It does not run
`wrangler`, so it never deploys.

## Red path

If `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` or `RELAY_TOKEN` is unset, the script
prints `missing required environment name(s): ...` and exits 1 before any deploy or check.
