# AGENTS.md — honeycomb-mcp-server

This repo is the Honeycomb MCP server. It serves tools over the Model Context
Protocol, routes a chat prompt to one action, runs the council vote check and
keeps the vault. It also holds the Supabase relay worker and the SQL that shapes
the ledger, the vote chain and the secrets.

Read this file first. Before you edit in a folder, read that folder's `AGENTS.md`.

## Hard stops for every change

- **R1 applies everywhere.** No code that signs, sends or reads a key ships
  without the checks in [docs/skills/R1-money-safe-coding.md](docs/skills/R1-money-safe-coding.md).
- **R2 applies everywhere here.** This repo reads and writes the ledger, the
  council and the vote function. Read
  [docs/skills/R2-honeycomb-ops.md](docs/skills/R2-honeycomb-ops.md) before any
  query, any vote count or any dispatch.
- A tool that moves money waits for Chenzo. The one exception is a trade that
  passed its vote, has good numbers, and has gas plus a fresh quote.

## If you are about to do X, read this first

| If you are about to... | Read |
| --- | --- |
| add or change an MCP tool, a route or a tool argument | [honeycomb/AGENTS.md](honeycomb/AGENTS.md) |
| count a vote, compute VP, or change `votes_needed()` | [honeycomb/AGENTS.md](honeycomb/AGENTS.md) |
| read or write a secret, or touch `cell_secret_get()` | [supabase/AGENTS.md](supabase/AGENTS.md) |
| write `chain_trade_intents`, `council_proposals`, `council_votes`, `fee_ledger` | [supabase/AGENTS.md](supabase/AGENTS.md) |
| change the relay worker or the `relay-agent` function | [relay-worker/AGENTS.md](relay-worker/AGENTS.md) |
| add or edit a page under `canon/` | [docs/skills/R5-doc-to-policy.md](docs/skills/R5-doc-to-policy.md) |
| look up which rule a file triggers | [docs/skills/TRIGGERS.md](docs/skills/TRIGGERS.md) |

## Four facts, never wrong

| Fact | Value |
| --- | --- |
| Chain | Base, chain id 8453. This repo reads it; it does not write it. |
| Live contract | `0xb157626af1AFC4438222895540Fad665D97C807d`. Read only from here. `config/council.json` is the record. |
| RPC | `https://base-rpc.publicnode.com` first. The dRPC paid key is rejected. Read only, no key in a URL. |
| Secrets | Supabase project `cgahfflzotplqsanetbb`, table `public.cell_secret_cells`, one door `cell_secret_get()`. Names and decisions go in a log. Values never do. |

The dRPC API tokens are read-only and come from the environment:
`DRPC_STATISTICS_TOKEN`, `DRPC_KEYS_TOKEN`, `DRPC_NODECORE_TOKEN`,
`DRPC_NODECORE_OWNER_ID`. Never print one.

## Rule files

- [docs/skills/R1-money-safe-coding.md](docs/skills/R1-money-safe-coding.md)
- [docs/skills/R2-honeycomb-ops.md](docs/skills/R2-honeycomb-ops.md)
- [docs/skills/R5-doc-to-policy.md](docs/skills/R5-doc-to-policy.md)
- [docs/skills/TRIGGERS.md](docs/skills/TRIGGERS.md)

## Check

`python3 scripts/check_agent_rules.py` fails when a rule id, a pointer or a fact
in these files disagrees with the tree. Run it before you commit.

## Cloud resources (free tier)

The workspace, the chain reads, the database and the relay are shared by all six repos.
Each resource, what it is for and its limit, is in `docs/skills/CLOUD-RESOURCES.md`.
Read that limit before you plan work around a service. Never write a token, a key or a
secret URL into a file, a commit or a report; say where it lives.
