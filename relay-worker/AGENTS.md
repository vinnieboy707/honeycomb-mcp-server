# AGENTS.md — relay-worker/ (the relay and the relay-agent function)

Read this before you change the relay, its routes, or the one write path into
Chronos.

**Trigger.** You are in this folder, or you edit `relay-worker/src/index.js`, the
Worker routes and its KV reads, `relay-worker/supabase/functions/relay-agent/index.ts`
(the `TABLES` map and the relay-token check), or anything under
`relay-worker/supabase/sql/`. If so, R1 and R2 apply now.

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
- A refusal names the failing check, the expected value and the value it saw. It
  sends nothing and writes no partial state.
- Never a token in a log or a reply. The relay token and the service role key
  stay in Supabase secrets.
- Long form: [docs/skills/R1-money-safe-coding.md](docs/skills/R1-money-safe-coding.md).

## R2 — honeycomb-ops

- The relay writes only these tables, and only these columns: `agent_events`,
  `ai_findings`, `reports`, `heartbeats`, `watchdog_state`. A new table or column
  in `TABLES` is a ledger change. It needs a vote.
- One more write, not in `TABLES`: `{table:"project_events"}` goes row by row through
  the hub's door `loop_event_write`, never a direct insert. The function forces
  project `relay`, mode `live` and the relay's kinds (`heartbeat`, `owner_note`,
  `owner_reply`, `alert`, `status`). Widening that list, or taking any of the three
  from the caller, is a ledger change and needs a vote.
- Honeycomb reads state, scores, votes, then refuses or dispatches. Only the
  money-path contract writes on-chain, and only after a passing vote.
- Vote rules: a trade needs a majority of voting cells plus main VP oversight; a
  code change needs 75% of all bots; each cell defines its own verification
  checkpoint.
- Ledger: Supabase `cgahfflzotplqsanetbb`. `chain_trade_intents` has no `id`
  column; `council_proposals` orders by `ts` and has no `created_at`.
- Real news is only one of three: a new intent row, an intent leaving
  `proposed`, or a new `fee_ledger` row. Say plainly whether money moved.
- Never a profit claim from an intent row. Only a fill counts.
- Long form: [docs/skills/R2-honeycomb-ops.md](docs/skills/R2-honeycomb-ops.md).

## Skills for this folder, one per area

Read the skill for the area before you edit that area. One area, one skill.

| If you are about to... | Read |
| --- | --- |
| change the hourly candle, a pick, a reused pick or `/candles` | [skills/candle-pipeline/SKILL.md](skills/candle-pipeline/SKILL.md) |
| add a route, a token check, a KV key, a TTL or a write | [skills/worker-runtime/SKILL.md](skills/worker-runtime/SKILL.md) |
| add an RPC call, a log scan, a block, a balance or a price | [skills/base-chain-reads/SKILL.md](skills/base-chain-reads/SKILL.md) |
| run the gate, deploy, change a cron or push to `main` | [skills/ship-it/SKILL.md](skills/ship-it/SKILL.md) |
| change a frozen fact, write a status, or touch a cap, a key or a signer | [skills/rules-and-claims/SKILL.md](skills/rules-and-claims/SKILL.md) |
| add or fix a check in `test/` | [skills/test-harness/SKILL.md](skills/test-harness/SKILL.md) |

The table is the trigger map. [skills/README.md](skills/README.md) has the same list
with the file each skill guards. `node skills/check.mjs` fails when a skill has no path
in this table.

## Local rules

- The relay Worker holds one Supabase key for the `/errors` pair only: `GET /errors`
  reads `public.error_log` (fallback `public.cell_log`), `POST /errors` writes one
  validated error row to `public.error_log`, and the key is never logged or echoed.
  No other Worker route reads a Supabase key.
  `relay-agent` holds the service role key for writes, and it accepts only an
  approved-device Ed25519 signed call (`x-device-pub`,
  `x-chronos-ts`, `x-chronos-sig` over `${ts}.${body}`, 60-second window, device
  status `approved` in `public.devices`). Keep that split and fail closed.
- The function never reads a private key, never signs and never touches an
  execution or trading table. A change that breaks that sentence is refused.
- The Worker reaches `relay-agent` only for project loop copies, signed as its own
  approved device `relay-worker` (`signLoopBody` in `src/core-base.js`, secrets
  `RELAY_DEVICE_KEY` and `RELAY_DEVICE_PUB`). That key signs loop copies only, is never
  logged or written to KV, and is never a wallet key. Do not weaken the function's check
  to let an unsigned copy in.
