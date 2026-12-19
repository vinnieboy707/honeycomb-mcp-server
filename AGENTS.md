# AGENTS.md — honeycomb-mcp-server

<!-- handoff-protocol:start (kit 1.2.0) — keep this block first in AGENTS.md; every agent reads it before anything else -->
## 0. Shared handoff — every agent, every session (Claude sessions, Freebuff, Chenzo)

This repository is worked by more than one agent. These rules stop two agents doing the same task twice. The git
hooks enforce them; `--no-verify` is forbidden and is caught again at push and at release.

**Start of session (once per clone):**
`node .agents/handoff.mjs start --agent <claude|freebuff|chenzo> --device <name>`
installs the hooks and prints the board: which items are claimed, which are free, the last handoff entries, and any
commit made without the hooks. Device is a plain name for the machine (`vdizzle`, `H8S8`, `EJCZ`, `oracle-vm`,
`claude-cloud`, `freebuff-cloud`); on a Chronos device use its pairing code from `chronos device`. Never an IP or a place.

**Before work:** take one item and only one.
`node .agents/handoff.mjs claim <item> --agent <you>` — refused if another agent holds it. Commit and push the claim at
once so the others see it. No item for the work? `node .agents/handoff.mjs add "<title>" --next "<next>" --agent <you>`.
If you also work from another queue (Freebuff's `queue_rows`, a Claude channel task), the claim here is the one that
counts for this repository.

**Every commit:** one handoff entry, written before `git commit`:
`node .agents/handoff.mjs note --agent <you> --item <id|none> --did "<what changed>" --next "<exact next action>" [--docs "<docs updated>"] [--verify "<command → result>"] [--done "<proof>"]`
The hook refuses a commit with no entry, an entry for an item someone else holds, or code under item `none` that is
not a chore. It adds `Agent:`, `Device:`, `Work-Item:` and `Handoff:` trailers to the commit message.

**End of session:** `node .agents/handoff.mjs wrapup --agent <you>` must print `ALL CHECKS PASS`: committed, pushed
(read from the remote), an entry for every claim, docs and CHANGELOG updated for code and feat/fix commits, the strict
audit clean on changed files (no syntax error, conflict marker or silent catch), tests green. If it fails, the
session is not finished: fix it, or write the gap as the `next` of your entry and say so.

**Who pushes where:** Freebuff is the agent that is around the most, so it pushes its work straight to `main` (the
push check refuses files that do not parse or hold conflict markers). Claude sessions work on `claude/<item>` branches
and open pull requests. Both write the same handoff note on every commit.

**Version releases:** follow `RELEASING.md`. Claude makes the final pass first:
`node .agents/handoff.mjs final-pass <version> --agent claude` proves every tool can break, every test can fail and
every file does what it says. `release-check <version>` refuses a version without that passing record, and a version
replaces the current one only if it passes every gate the last release passed. Freebuff can see where a version stands
with `final-pass <version> --agent freebuff --dry`.

**The `final` branch** is shared work: its gaps are ledger items named `final-…`, claimed like any other item.

The full process is in `CONTRIBUTING.md`; the format is in `handoff/README.md`; the target is the `final` branch
(`FINAL.md` there).
<!-- handoff-protocol:end -->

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
