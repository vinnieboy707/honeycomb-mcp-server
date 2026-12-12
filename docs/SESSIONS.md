# SESSIONS — one objective per session

A session is not a chat turn. A session ends when its exit gate is true.
Owner: `CELL VP`. Checked by `scripts/check_governance.py`.
Words are used in the sense of [VOCABULARY.md](VOCABULARY.md).

Rule: a gate item is true or false. No evidence, no move. Only a
mainnet-class item stops for Chenzo. Everything else VP decides and reports.

| ID | Objective (one sentence) | Owner | Class | Depends on |
| --- | --- | --- | --- | --- |
| S-00 | Define every word we use and make a script that fails when one is broken. | `CELL COMPLIANCE` | config | — |
| S-01 | Stand up `CELL VP` so one cell decides all config-class work and records each decision. | `CELL COUNCIL` | config | S-00 |
| S-02 | Bring every Supabase surface to `complete`: schema, edge function, RLS, read-back. | `CELL SUPABASE` | config | S-01 |
| S-03 | Bring every GitHub surface to `complete`: workflows, CI, push, pull, and proof the files land. | `CELL GITHUB` | config | S-01 |
| S-04 | Make `CELL WATCH` check every component and report to `CELL VP` in one pass. | `CELL WATCH` | config | S-02, S-03 |
| S-05 | Put every component in `COMPONENTS.md` with an owner and a verify step, and make CI run all checks. | `CELL COMPLIANCE` | config | S-02, S-03 |
| S-06 | Build the vote gate: proposals, votes, hash chain, verify command. | `CELL COUNCIL` | config | S-01 |
| S-07 | Turn the four existing documents into rules with ids, bindings and checks. | `CELL RESEARCH` | config | S-06 |
| S-08 | Run the strict checks on a 24/7 loop as a systemd unit on the owner's machine. | `CELL MAINT` | config | S-05 |
| S-09 | Set the first real secret value, by Chenzo's hand only. | `CELL CORE-SECRETS` | mainnet | S-02 |
| S-10 | Read real Base pool state and replay one candidate against real history. | `CELL BASE-HUNT`, `CELL BASE-SIM` | config | S-07, S-08 |
| S-11 | Repeat the Base shape on Arbitrum: one rule, one hunter, one replay. | `CELL ARB-DOCS`, `CELL ARB-HUNT` | config | S-10 |
| S-12 | Pick one Solana program and read real account data for it. | `CELL SOL-DOCS`, `CELL SOL-HUNT` | config | S-11 |
| S-13 | Cut over to production with a written order, a timed run and a rollback line. | `CELL DEPLOY` | mainnet | S-10, S-11 |
| S-14 | Keep the loop honest after cutover: daily report, weekly component sweep. | `CELL VP`, `CELL WATCH` | config | S-13 |

## Order

A session may start when the row above it is `complete`, or when `CELL VP`
records a written reason the dependency does not apply.
