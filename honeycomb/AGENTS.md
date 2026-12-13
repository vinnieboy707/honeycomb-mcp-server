# AGENTS.md — honeycomb/ (tools, routes, council)

Read this before you touch an MCP tool, a route, the council or a secret read.

**Trigger.** You are in this folder, or you edit `honeycomb/mcp.py` (the `TOOLS`
list and `MCPServer.call_tool`), `honeycomb/router.py` (`Router.route`, `_do_scan`,
`_do_status`, `_do_remember`, `_do_drpc`), `honeycomb/council.py`
(`votes_needed`, `chain_hash`, `CouncilRefused`), `honeycomb/vp.py` (`VP.decide`,
`VP.executive`), `honeycomb/secrets.py`, `honeycomb/vault.py`, or
`honeycomb/drpc.py`. If so, R1 and R2 apply now.

## R1 — money-safe-coding

- No code that signs a transaction or moves funds ships without the bank-level
  checks: chain id, checksummed address, amount, destination, sender balance,
  gas, nonce, and a proven refusal path. Prove the refusal with a test, not a
  comment.
- Never take a private key, seed or API secret in chat. Secrets live on the
  operator's device or in Supabase `public.cell_secret_cells`. Keys are never
  printed, never committed.
- Every terminal command for Chenzo is ONE line, copy-paste ready. No heredocs,
  no backslash continuations, no `!`. Termux garbles multi-line pastes.
- Phone Termux is the main device. If a paste is garbled, give the vdizzle
  (Linux) form.
- Refuse instead of continue on: chain id mismatch, unknown token mapping,
  missing allowance for the flash loan, stale quote, gas above the ceiling,
  balance below the amount plus gas, vote not passed.
- Money moves, contract changes, cap raises and floor cuts wait for Chenzo. The
  exception is a trade that passed its vote, has good numbers, and has gas plus
  a fresh quote.
- A refusal names the failing check, the expected value and the value it saw. It
  exits non-zero or raises. It sends nothing and writes no partial state.
- Never a key in a file, a log, an exception message or a reply. Never a catch
  that continues on a money path. A test proves the refusal too.
- Long form: [docs/skills/R1-money-safe-coding.md](docs/skills/R1-money-safe-coding.md).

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
- Never a column that does not exist. Read `supabase/sql/` first.
- Never "activity" from an empty read. A failed read is a failure, not zero.
- Never a profit claim from an intent row. Only a fill counts.
- Long form: [docs/skills/R2-honeycomb-ops.md](docs/skills/R2-honeycomb-ops.md).

## Facts

- Chain: Base, chain id 8453. RPC: `https://base-rpc.publicnode.com` first.
- Live contract: `0xb157626af1AFC4438222895540Fad665D97C807d`, read only.
- A secret comes from `cell_secret_get()`. The value never enters a log.
