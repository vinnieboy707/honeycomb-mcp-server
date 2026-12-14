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

## The exit gates

### S-00 — Vocabulary

1. `docs/VOCABULARY.md` defines finished, complete, verified and every other word we use.
2. `scripts/check_governance.py` fails on a banned phrase and on a session with no gate.
3. A red case shows the checker failing on a broken copy, and the real files pass.

### S-01 — `CELL VP`

1. `CELL VP` has a row in the cell list and a rule id for its decisions.
2. A mainnet-class action cannot proceed without a letter; the refusal code is `needs_letter`.
3. One real config-class decision sits in `cell_log` with its evidence.

### S-02 — Supabase

1. Every file in `supabase/sql/` is applied and read back: tables, RLS, grants.
2. `relay-agent` answers one real request and its allowlist is unchanged.
3. A wrong token is refused by every door, and no row is written.

### S-03 — GitHub

1. Every workflow runs on one real push, and the result is on record.
2. A pushed file reads back the same sha from a fresh fetch.
3. CI fails on a broken test and passes on a good one, and branch protection is on.

### S-04 — `CELL WATCH`

1. One command checks every row in `COMPONENTS.md` and returns a list.
2. Each surface class has a red case: SQL, HTTP, worker, function, CI.
3. The report is one `VP-REPORT` row with counts and no value.

### S-05 — Components and CI

1. Every component has an owner cell and a verify command.
2. `verify.yml` runs compile, tests, queue check and governance check.
3. The workflow fails on a broken file and passes on a good one.

### S-06 — The vote gate

1. `council_proposals` and `council_votes` exist with append-only triggers.
2. A vote with no evidence log id is refused; a tampered row fails the hash check.
3. A test vote passes, and the result is recomputed, never stored.

### S-07 — Research

1. Each of the four documents gets a hash and a doc id.
2. Every rule has an id, a version, a quote and a binding.
3. `rule_gaps` lists every rule with no check, honestly.

### S-08 — The strict loop

1. A systemd user timer runs the strict suite on a fixed period, and the last result is readable with `systemctl --user list-timers`.
2. A red test makes the loop exit non-zero and writes one `cell_log` row that names the failed cell.
3. S-08 is marked `complete` only with the first real timer run on record. The loop does not exist yet (Q-014).

### S-09 — The first secret value

1. Chenzo sets one value in `public.cell_secret_cells`; the value appears in no file, log or report.
2. `cell_secret_get()` returns a value for that one name and `not_active` for every other name.
3. A test proves the wrong-token refusal, and the row count is unchanged by it.

### S-10 — The Base read and replay

1. One read against Base chain id 8453 returns a real Aave pool value, with the block number on record.
2. One candidate replay uses recorded block data and states its sample size, window, source and the fees it pays.
3. The replay writes, signs and sends nothing, and the live contract address is unchanged.

### S-11 — Arbitrum

1. One Arbitrum rule, one hunter and one replay exist, in the same shape as S-10.
2. The replay states its sample size, window, source and fees, and no number is copied from Base.
3. The chain id is read from the node answer, not from a constant.

### S-12 — Solana

1. Chenzo names one program; the read uses that program id and no other.
2. One real account read returns data, with the slot number on record.
3. The read is read-only: no keypair is loaded and nothing is signed.

### S-13 — Cutover

1. A written order lists each step, its command, its rollback line and its gate.
2. One timed run of the order is on record with measured times, not estimates.
3. Chenzo's letter is on record before any mainnet-class step runs.

### S-14 — After cutover

1. A daily report row lands with counts and no secret value.
2. A weekly component sweep covers every row in `COMPONENTS.md`.
3. A red case shows the report naming a failed surface, so an empty report is not read as health.
