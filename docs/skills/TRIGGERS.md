# TRIGGERS — what you are about to touch, and the rule to read

Find your file or command in the first column. Read the rule in the last column
before you edit. The long form of every rule is in this folder.

| Trigger | Where it lives | Rule |
| --- | --- | --- |
| Reading a secret, a token or a key; changing `cell_secret_get()` | `honeycomb/secrets.py`, `supabase/sql/secrets.sql`, `supabase/sql/secrets_seed.sql` | [R1](R1-money-safe-coding.md) |
| Sending, signing or dispatching; changing the relay token check | `relay-worker/supabase/functions/relay-agent/index.ts`, `honeycomb/router.py` | [R1](R1-money-safe-coding.md) |
| Changing an MCP tool or a route that can act | `honeycomb/mcp.py`, `honeycomb/router.py` | [R1](R1-money-safe-coding.md) |
| Writing or reading `chain_trade_intents`, `council_proposals`, `council_votes`, `fee_ledger` | `supabase/sql/council_vote.sql`, `supabase/sql/cell_log.sql`, `scripts/supabase_migrate.py` | [R2](R2-honeycomb-ops.md) |
| Counting a vote, computing VP, or changing `votes_needed()` | `honeycomb/vp.py`, `honeycomb/council.py`, `supabase/sql/council_vote.sql` | [R2](R2-honeycomb-ops.md) |
| Adding a table or a column the relay may write | `relay-worker/supabase/functions/relay-agent/index.ts` (`TABLES`) | [R2](R2-honeycomb-ops.md) |
| Adding or editing a canon page | `canon/HONEYCOMB-runbook-v15.md`, `canon/HONEYCOMB-v22-mindstate.md` | [R5](R5-doc-to-policy.md) |
| Ingesting a vendor document or writing a policy from one | `scripts/`, `docs/`, `canon/` | [R5](R5-doc-to-policy.md) |
| Saying a proposal passed, a trade is live, or money moved | any report or reply that names a state | [R2](R2-honeycomb-ops.md) |

## Check it

`python3 scripts/check_agent_rules.py` fails when a rule named here has no file
in this folder, when a pointer does not land on a file, or when a chain id or an
address in an `AGENTS.md` disagrees with `config/council.json`.

## Auto-triggers

The skill this repo needs most is `docs/skills/R1-money-safe-coding.md`: it serves the
tools that can act, so every new tool, route and secret read answers to R1 first.

| Trigger word or phrase | Skill file it activates | The one hard stop |
| --- | --- | --- |
| transaction, send, sign, deploy, approve, allowance, wallet, mainnet, real money, gas, nonce, Termux | `docs/skills/R1-money-safe-coding.md` | A tool that moves money waits for Chenzo. |
| key | `docs/skills/R1-money-safe-coding.md` | A secret value never leaves `cell_secret_get()`; names and decisions may be logged, values never. |
| cap, floor, pause | `docs/skills/R1-money-safe-coding.md` | No cap raise, floor cut or pause removal without a human word. |
| keeper, liquidation, bot | `docs/skills/R2-honeycomb-ops.md` | A keeper state comes from its row, not from the last chat. |
| ingest, docs, canon, cite, fee, limit, parameter, policy | `docs/skills/R5-doc-to-policy.md` | A canon page with no source line is a failure, not a draft. |
| profit, edge, spread, gap, arbitrage, route, venue, bps, slippage, net, ROI | `docs/skills/profit-and-positions.md` | An empty `fee_ledger` means no money moved. A quote is never profit. |
| a new chain, bring it live, widen the scanner, how far has it got | `docs/skills/R2-honeycomb-ops.md` | A new chain means new ledger columns and the vote that may write them. |

`docs/skills/doc-to-policy.md` and `docs/skills/profit-and-positions.md` are the working
checklists beside these rule files. The rule file stays the authority.
