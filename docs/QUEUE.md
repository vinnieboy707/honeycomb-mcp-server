# The execution queue

One log of every piece of work asked for. It answers three questions: what is done, what is next, and what waits on a person.

- Owner: Chenzo.
- Keeper: `CELL MAINT`.
- Started: 2026-12-12.

## The states

| State | Meaning |
| --- | --- |
| `done` | The work is on `main`, or applied to the project, with evidence in the last column. |
| `next` | The top of the queue. At most one row holds this state. |
| `queued` | Named, ordered, not started. It has a first action written down. |
| `blocked` | It waits on a decision from Chenzo. The question is written in the row. |
| `open` | A defect that exists now. It is not fixed. |

## The queue

| ID | Your ask | Cell | State | Next action | Evidence |
| --- | --- | --- | --- | --- | --- |
| Q-001 | Settle the cell architecture as a spec | `CELL COUNCIL` | `done` | — | `docs/COUNCIL.md`, commit `521e39a` |
| Q-002 | The same structure as data | `CELL REGISTRY` | `done` | — | `config/council.json`, commit `1d12053` |
| Q-003 | Build `CELL CORE-SECRETS` for real: schema | `CELL CORE-SECRETS` | `done` | — | `supabase/sql/secrets.sql`, commit `343c6f7`; 4 tables live in `cgahfflzotplqsanetbb` |
| Q-004 | The inventory of secret names, no values | `CELL CORE-SECRETS` | `done` | — | `supabase/sql/secrets_seed.sql`, commit `b96f842`; 25 rows declared, 3 signing, 0 active |
| Q-005 | The stdlib reader with one job | `CELL CORE-SECRETS` | `done` | — | `honeycomb/secrets.py`, commit `6fc02ad`; byte-identical to the pushed copy |
| Q-006 | Tests that prove the refusals | `CELL CORE-SECRETS` | `done` | — | `tests/test_secrets.py`, commit `cbf9ebd`; 21 tests pass from the pushed copy |
| Q-007 | A short section for the cell in the spec | `CELL CORE-SECRETS` | `done` | — | `docs/COUNCIL.md` §15 |
| Q-008 | The first real secret value | `CELL CORE-SECRETS` | `blocked` | Chenzo picks one name and sets it as the service role. Suggested: `RPC_BASE_PRIMARY`. | No value exists. Every read refuses with `not_active`, which is correct today |
| Q-009 | One commit for the spec files plus this piece | `CELL MAINT` | `open` | Decide: accept six commits, or add one commit that says so in its message. The three pair messages cannot be amended here. | `1d12053`, `b96f842`, `6fc02ad` each describe one file more than they hold |
| Q-010 | The workspace and `main` must agree | `CELL MAINT` | `done` | — | This turn: both local files now say "21 tests". `diff` against `main` is empty for the spec |
| Q-011 | One log table for every cell (`cell_log`) | `CELL LOGS` | `next` | Write the table from `docs/COUNCIL.md` §9, then one writer that refuses an empty `trace_id` | Build order step 1. Top of the queue now |
| Q-012 | The vote gate: proposals, votes, hash chain | `CELL COUNCIL` | `queued` | Build the two tables and the verify command | Build order step 2. Not started |
| Q-013 | Rules out of the four existing documents | `CELL RESEARCH` | `queued` | Ingest `canon/` and `relay-worker/POLICY.md` into `rules` | Build order step 4. Not started |
| Q-014 | `CELL MAINT` runs strict checks on a loop | `CELL MAINT` | `queued` | Wire the strict commands to a 24/7 loop and a failure signal | The checks exist. The loop does not |
| Q-015 | The Base hunter and simulator | `CELL BASE-HUNT`, `CELL BASE-SIM` | `queued` | Read real Aave Base pool state, then replay one candidate | Build order step 6. Not started |
| Q-016 | Arbitrum, same shape as Base | `CELL ARB-DOCS` | `queued` | Ingest Aave V3 Arbitrum docs first | Nothing exists for Arbitrum |
| Q-017 | Solana | `CELL SOL-DOCS` | `blocked` | Chenzo names one program and one opportunity type | No Solana work can start without that choice |
| Q-018 | Who writes a log row for the Base keeper | `CELL BASE-EXEC` | `blocked` | Chenzo decides: directly, or only through `CELL LOGS` | Open question in `config/council.json` |
| Q-019 | The four registry columns `tier`, `chain`, `votable`, `can_sign` | `CELL REGISTRY` | `queued` | Add the columns with a migration in `honeycomb/vault.py`, then backfill the 21 canon rows from `docs/COUNCIL.md` §4 | `docs/COUNCIL.md` §3.2 is the spec. No column exists and no code reads one today |

## The rule that keeps this file true

1. **Nothing here runs by itself.** No background worker, no 24/7 loop exists
   yet (Q-014). "Active" means one turn in the chat holds the row. A row that
   says `next` or `queued` is not being worked on between turns.
2. **A row moves only with evidence.** A commit sha, a test count, or a fact
   read from the database. A memory of doing it does not count.
3. **No row is deleted.** A row that stops mattering becomes `done` with the
   reason, or moves to the "Not doing" list below.
4. **At most one row is `next`.** Two rows called next means neither is next.
5. **A `blocked` row names the person and the question.** "Waiting" is not a
   state. "Waiting on Chenzo to name the first secret" is.
6. **A script checks all of the above.** `python3 scripts/check_queue.py`
   fails when a state word is wrong, when no row or more than one row is
   `next`, when a `done` row has no evidence, or when a `blocked` row does not
   name Chenzo. A queue that cannot be checked is a wish list.

## Not doing

| Row | Why |
| --- | --- |
| none yet | — |

## Log

Newest last. One line per move.

- 2026-12-12 — Queue opened. Q-001 to Q-007 marked `done` from the six commits
  on `main`. Q-008, Q-017, Q-018 marked `blocked`: each needs a decision, not
  code. Q-010 closed: the workspace copies of the spec now say 21 tests, the
  same as `main`.
- 2026-12-12 — Q-009 stays `open` and is written down rather than hidden. The
  push tool cut three payloads, so one commit became six, and three messages
  promise a file they do not hold.
- 2026-12-12 — Added `scripts/check_queue.py`. It reads this table and fails on
  a broken state word, a missing or doubled `next`, a `done` row with no
  evidence, and a `blocked` row that does not name the person. Q-011 moved to
  `next`: it is the top of the queue and the next piece of work.
- 2026-12-13 — Q-019 opened: `docs/COUNCIL.md` §3.2 promised four registry
  columns and §3.1 promised name aliases. The alias sentence is corrected to say
  what the code does. The columns are now a `queued` row with a first action, so
  the spec is tracked instead of called a later job.
