# AGENTS.md — supabase/ (schema, vote function, secrets)

Read this before you change any SQL, any table, or the vote function.

**Trigger.** You are in this folder, or you edit `supabase/sql/council_vote.sql`
(`council_proposals`, `council_votes`, `council_vote_hash`, `council_vote_chain`),
`council_vote_hash_fix.sql`, `secrets.sql` (`cell_secret_get`,
`cell_secret_cells`, `cell_secrets`), `secrets_seed.sql`, `cell_log.sql` or
`000_migrations.sql`, or you run `scripts/supabase_migrate.py` and
`scripts/supabase_audit.py`. If so, R2 applies now.

## R2 — honeycomb-ops

- Honeycomb reads state, scores, votes, then refuses or dispatches. Only the
  money-path contract writes on-chain, and only after a passing vote.
- Vote rules: a trade needs a majority of voting cells plus main VP oversight; a
  code change needs 75% of all bots; each cell defines its own verification
  checkpoint.
- Ledger: Supabase `cgahfflzotplqsanetbb`. Tables: `chain_trade_intents` has no
  `id` column (it uses `proposal_id`, `state`, `route`, `amount_usd`,
  `written_at`); `council_proposals` orders by `ts` and has no `created_at`;
  also `council_votes`, `fee_ledger`, `cell_secret_cells`.
- Real news is only one of three: a new intent row, an intent leaving
  `proposed`, or a new `fee_ledger` row. Say plainly whether money moved: `sent`
  plus a fee row is yes; anything else is no.
- Read-only until numbers prove a route pays after all fees.
- Never a column that does not exist. This folder is the schema: read it first.
- Never "activity" from an empty read. A failed read is a failure, not zero.
- Never a profit claim from an intent row. Only a fill counts.
- Long form: [docs/skills/R2-honeycomb-ops.md](docs/skills/R2-honeycomb-ops.md).

## Local rules

- The vote chain is append-only. `council_is_append_only()` is the guard; a new
  `update` or `delete` path needs a vote, not just a migration.
- `cell_secret_get()` is the only door to a secret. Do not add a second read.
- Run migrations in the order the files name: `secrets.sql` before
  `council_vote.sql`.
