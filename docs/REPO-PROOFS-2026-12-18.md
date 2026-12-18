# Repo proofs for `g-repo-*` queue rows — 2026-12-18

Owner: buffy. Scope: the 78 queued rows in `public.queue_rows` (Supabase project `cgahfflzotplqsanetbb`) whose id starts with `g-repo-` (batches B23, B24, B25). No money moved, no contract changed, no schema changed, no key touched.

Read times:
- GitHub API `repos/vinnieboy707/<repo>/commits/main`: 2026-12-18T07:22:12Z (California 2026-12-17 11:22 PM PST).
- Fresh shallow clones and local gates/tests: 2026-12-18T07:07–07:26Z (California 2026-12-16 11:07 PM – 11:26 PM PST).
- Queue readback after writes: 2026-12-18T07:31Z (California 2026-12-17 11:31 PM PST).
- Proof sheet artifact `01a27f85-ebb0-72c6-ae38-58fbb343609d` rev 1 and `docs/PROOFS.md`: read 2026-12-18T07:08Z (California 2026-12-16 11:08 PM PST).

## Result

- Slice rows: 78 (B23 30, B24 24, B25 24).
- Marked `done`: 66.
- Left `queued`: 12 (10 `proof-a`, 2 `verify-a`).
- All 78 rows: `revision` 3 or 4, `updated_by='buffy'`, `row_hash` recomputed with the pipe formula; readback `bad_hash=0`, `done_missing_proof_fields=0`.
- `public.completed_stages`: 66 new rows, `stage='repo'`, ids 408–473, one per done row, evidence copied from `queue_rows.evidence`.
- Whole `g-repo-*` family after this pass: 80 rows, 68 done (66 new + 2 head rows already done), 12 queued.

## Per-repo proof

| Repo | Head on main (GitHub API 2026-12-18T07:22:12Z) | Verify gate | Tests | Done rows (of queued slice) |
|---|---|---|---|---|
| aave-keeper-base | `d6e4a869a78902505592c4d09d43df9a59c6aec3` | `npm run verify` exit 0 | `npm test` 1713 pass 0 fail; relay 15; contract 80 pass 29 skipped; balance 16 | 6 (proof-a queued) |
| honeycomb-mcp-server | `6390e0265e350504de3bbf26f6ad61582b949bb4` | relay gate exit 0 (syntax + 14 checks, 732 pass 0 fail) | python 309 OK; relay 732 pass 0 fail; secrets 21 OK | 6 (proof-a queued) |
| honeycomb | `b4556b35379b84053a8c95f4672739e5f2589ef8` | strict python + checks exit 0 | 659 tests OK; secrets 21 OK | 7 (proof-a queued) |
| honeycomb-cells | `e0b731b3f29d3c9c8cc87b9d7bb2a4ecfee9de68` | checks exit 0 | 35 tests OK; rule_skills 16 OK; rule_r8 7 OK | 7 (proof-a queued) |
| chronos-arb-contracts | `2db9864dd731cb719f2bcb60dcfe4fc27a768bf5` | `sh scripts/run-rule-tests.sh` exit 0 | forge 47 pass 0 fail; node tools 28 pass 0 fail | 7 (proof-a queued) |
| chronos-console | `d0815fe07a68e4c2c65afb99495a8306e1154812` | seal `verify` exit 0; `release-check --fresh` exit 1 | full suite 1242 tests, 1223 pass, 2 fail, 17 skipped | 6 (proof-a + verify-a queued) |
| chronos-console-v2 | `29c093f2d73d65fa6c3d42beb3e4b28e8abb0dc9` | seal `verify` exit 0; `release-check --fresh` exit 1 | full suite 855 tests, 848 pass, 4 fail, 3 skipped | 6 (proof-a + verify-a queued) |
| command-board | `382ba69c587c24ec0e51fca37a2c34df928740fb` | `npm test` exit 0 | 18 checks PASS + 8 loop-health tests PASS | 7 (proof-a queued) |
| fl-v2 | `1995b1dd8d8a5e755449a5700a1c3558614aee6a` | bundled `npm run verify` RESULT PASS exit 0 (with live Base RPC) | hardhat 12 passing | 7 (proof-a queued) |
| honeycomb-research | `78c7ac601ed6e5a163dfe2f58b4e431cef7376ec` | `npm test && npm run check:stats` exit 0 | 55 pass 0 fail | 7 (proof-a queued) |

Row-level evidence for every row is in `public.queue_rows.evidence` with value, source, UTC time and California time.

## Rows left queued and exact blockers

### `proof-a` — 10 rows, one per repo

Ids: `g-repo-aave-keeper-base-proof-a`, `g-repo-honeycomb-mcp-server-proof-a`, `g-repo-honeycomb-proof-a`, `g-repo-honeycomb-cells-proof-a`, `g-repo-chronos-arb-contracts-proof-a`, `g-repo-chronos-console-proof-a`, `g-repo-chronos-console-v2-proof-a`, `g-repo-command-board-proof-a`, `g-repo-fl-v2-proof-a`, `g-repo-honeycomb-research-proof-a`.

Blocker: repo is not listed in a proof sheet. Proof sheet artifact `01a27f85-ebb0-72c6-ae38-58fbb343609d` rev 1 covers edge functions, skills and features only; 0 matches for each repo name. `docs/PROOFS.md` has 0 matches for each repo name. State stays `queued`, revision 3, with the failed proof read in `evidence`.

### `verify-a` — 2 rows

- `g-repo-chronos-console-verify-a`: `node bin/chronos.cjs release-check --fresh` exit 1. Failing checks: `server` (alerts, decisions, ingest differ from the deployed record; deploy or record-deployed needed) and `tests` (2 failures: plan ledger open item `deploy-changed-alerts-decisions-and-ingest-serve` has no `estimateMin`; releasegate server hash test). Seal `verify` exits 0.
- `g-repo-chronos-console-v2-verify-a`: `node bin/chronos.cjs release-check --fresh` exit 1. Failing check: `tests` (4 failures: `chainsignals.test.cjs` missing `data/lessons.json`, `cycles.test.cjs`, `engine-service.test.cjs` timeout, `providers.test.cjs`). `server` check passed; seal `verify` exits 0.
