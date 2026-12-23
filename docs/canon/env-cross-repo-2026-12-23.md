# Environment variable names for the other two repos (m338)

Read time: 2026-12-23 (PT). Source: files in this repository only. Names only; no value.

The other two repos are `aave-keeper-base` and `honeycomb-cells`. They appear with
`honeycomb-mcp-server` as the three relied-on repos in `docs/CONNECTIONS-2026-12-18.md:5`.
Rule for this file: list a name only when it is present in a file in this
repository. Do not invent a name from another repo.

## aave-keeper-base

Names for `aave-keeper-base` that are present in this repo's files:

| Name | File and line | Source in this repo |
| --- | --- | --- |
| `KEEPER_DRY_RUN` | `supabase/sql/secrets_seed.sql:51` | `cell_secrets` seed row, kind `'env'` |
| `KEEPER_MIN_PROFIT_WEI` | `supabase/sql/secrets_seed.sql:52` | `cell_secrets` seed row, kind `'env'` |
| `KEEPER_MAX_GAS_PRICE_WEI` | `supabase/sql/secrets_seed.sql:53` | `cell_secrets` seed row, kind `'env'` |
| `ARB_MIN_PROFIT_WEI` | `supabase/sql/secrets_seed.sql:54` | `cell_secrets` seed row, kind `'env'` |
| `ARB_MAX_GAS_PRICE_WEI` | `supabase/sql/secrets_seed.sql:55` | `cell_secrets` seed row, kind `'env'` |
| `SOL_MIN_LAMPORTS` | `supabase/sql/secrets_seed.sql:56` | `cell_secrets` seed row, kind `'env'` |
| `SOL_COMPUTE_UNIT_PRICE` | `supabase/sql/secrets_seed.sql:57` | `cell_secrets` seed row, kind `'env'` |
| `KEEPER_WEBHOOK_URL` | `relay-worker/README.md:259` | aave keeper sender, aave keeper env (m271 table) |
| `KEEPER_WEBHOOK_TOKEN` | `relay-worker/README.md:260` | aave keeper sender, aave keeper env (m271 table) |
| `ARB_RPC_URL` | `handoff/README.md:20` | workspace env name example for the keeper baseline |

`supabase/sql/secrets_seed.sql:50` names `aave-keeper-base/.env.example` as the
source of the seed comment. The seed also has rows of other kinds; those are not
environment variable names and are not listed here.

## honeycomb-cells

No `honeycomb-cells`-specific environment variable name is present in this
repo's files. No name is listed and none is invented. `docs/CONNECTIONS-2026-12-18.md`
describes `honeycomb-cells` callers with shared credentials only; no new name.
