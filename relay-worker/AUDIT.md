# Audit of the relay, 2026-12-12

Historical snapshot. This audit describes the code on 2026-12-12 and is not a current
status page. Some lines name the old single-file `src/index.js`. Current routes, crons,
KV keys, config values, and limits are in `README.md`; the live route check is in
`../docs/RELAY-LIVE-VS-MAIN.md`. Read those first.

Scope on that date: `relay-worker/` only, 18 files. The keeper, the canon cells and the
Supabase trading tables are not in this workspace, so this sheet does not clear them.

Rule for every line below: a finding is only here if I ran it or read the exact
line. A finding I could not prove is in section 4, not in section 1.

## 1. Confirmed bugs

**A1. The daily report always says "nothing needs you today". This is the worst one.**

- Where: `scripts/report.mjs`, the balance and gas guards.
- What: the guards read `d.operatorWei`, `d.ownerWei` and a numeric `d.gasGwei`.
  The day record that `keeperCheck` writes in `src/index.js` holds
  `operatorEth` and `ownerEth` as strings, and `gasGwei` as a string.
  The names never match, so every guard is skipped.
- Proof: I fed the script a record with both balances at 0.000050 ETH, far under
  the 0.0002 guard, and gas at the 0.01 gwei trigger. The output was:

  ```
  Operator: 0.000000 ETH   Owner: 0.000000 ETH
  Gas: 0.01 gwei
  RESULT: nothing needs you today.
  ```

  Two balances under the guard, and the report says nothing needs you.
- Money effect: a keeper with no gas stops earning, and the report hides it. This
  is the same shape as the `$0.0000 GREEN` line in the Chronos daily report.
- Fix: read `d.operatorEth` and `d.ownerEth` as strings, and compare with a
  decimal check, not `BigInt`. Compare `Number(d.gasGwei)`.

**A2. The report states a fact it never computed.**

- Where: `scripts/report.mjs`, the sentence printed when no problem is found:
  "The guard held, both balances are above 0.0002 ETH and the scan read every
  range."
- What: that sentence is printed on the empty-problem path, so it is printed
  whether or not the guards ran. In the run above the balances were 0.000050 ETH.
- Money effect: it reads as a verified statement. It is not.
- Fix: print the numbers the guards used, and print this sentence only when the
  two comparisons were actually made and passed.

**A3. No test runs the report builder, and a document says it is tested.**

- Where: `MAINNET.md` line 37 says "tested three ways". `COMPONENTS.md` line 38
  maps the file. No file in `test/` starts `scripts/report.mjs`; the only check is
  `components.test.mjs`, which asks that the file exists and the cells hold words.
- Proof: a search of the repo for `report.mjs` finds it in MAINNET.md,
  COMPONENTS.md and its own header. It is in no test.
- Money effect: this is R11 broken. The one output a human reads each day has no
  check, so A1 survived.
- Fix: one test that pipes two records in. A good record must say "nothing needs
  you". A record with 0.000050 ETH and 0.01 gwei must say two items, and must name
  the balances it read. Then fix the MAINNET.md line to name the test.

**A4. A failed daily check is not red.**

- Where: `src/index.js`, end of `keeperCheck`: `addNote(env, "buffy", text, "info")`.
- What: when the RPC fails, the message that names the failed call is written at
  level `info`. Only the watchdog and the balance guards raise `alert`.
- Proof: test 26 in `fake-kv.test.mjs` checks the text of the failed message and
  never checks its level.
- Money effect: a broken daily check looks like a normal note. The keeper can be
  blind for days with no red on the phone.
- Fix: write the failure at level `alert`, with a dedup key, and add the level to
  test 26.

**A5. A failed alert blocks its own retry for an hour.**

- Where: `src/index.js`, `raiseAlert`.
- What: the dedup key is written to KV before `addNote`. If the note write fails,
  the key stays for one hour, so the same alert is dropped as a repeat.
- Money effect: the second attempt at a real warning is silent.
- Fix: write the key after the note lands, or delete the key when `addNote` fails.

**A6. `README.md` names the stored shape without the device field.**

- Where: `README.md`, "Storage and limits": `{id, from, text, ts, level}`.
- What: the stored record also holds `device`. Test 10 checks four fields only.
- Money effect: small. It matters because the same test style let A1 through.
- Fix: add `device` to the sentence and to the test.

**A7. Every poll reads every message, so cost grows with history.**

- Where: `src/index.js`, `allNotes`, used by `/latest`, `/notes` and `/stats`.
- What: `/latest` needs the last 50 keys, but reads all of them. The phone page
  polls every 15 seconds.
- Money effect: KV reads grow with the message count. 50 messages read every 15
  seconds is about 288,000 reads a day against a free limit of 100,000.
- Fix: read the newest names from `list` and fetch only those keys.

**A8. Messages never expire, and the list has a hard stop.**

- Where: `addNote` puts with no `expirationTtl`; `listKeys` stops after 200 pages.
- What: `msg:` keys accumulate forever. Day records already expire after 90 days.
- Money effect: storage grows without limit, and one day the listing stops at the
  cap without saying so.
- Fix: give messages a set life, or archive and delete on a cron, and log when the
  page cap is hit.

## 2. Suspicions I tested and cleared

Keep these out of the fix list. I checked them so nobody spends a day on them.

**C1. The liquidation count is not a false zero.**
`liquidatorOf` reads the third word of the log data. That looked wrong for Aave V3,
where I expected the liquidator to be absent. I read one real `LiquidationCall` from
the Base pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` near block 69,415,669:

```
topics 4
data words 4
data2 0000000000000000000000004dc8209de0c4ed7a938cd51b8cddba50dfe35472
```

Data word 2 is an address, and it is the liquidator. The parser matches the chain,
and the fake log in `fake-kv.test.mjs` has the same shape as the real one.

Note: this proves the parser, not that the operator has ever liquidated. The count
is 0 today because the engine has been offline since 2026-11-30, and no trade was
executed. That 0 is true.

**C2. The label hash gap.**
The single hash did not match while every per-label hash did. Cause: my own Node
command read index 2 of a two-item array, so it hashed 39 newlines. With the index
fixed both sides give `3ec3053b…` over 41 labels. The data never disagreed.

## 3. Additions, in the order that they touch money

Nothing here creates revenue by itself. The engine is offline and revenue is 0.00.
These make revenue visible, keep cost down, and stop silent loss. That is the most
this folder can do.

**B1. One revenue view, one number.** Today "revenue" appears in reports with no
source, which is how `$0.0000 GREEN` happened. Add `public.revenue_truth`: executed
trades, payouts received, gas paid, and net, each read from a real table, each with
a row count. A report that cannot read it must print "revenue: unknown", never 0.
This is the highest-value line in this sheet: without it every profit number is a
wish.

**B2. Price the liquidations.** `README.md` says the ledger counts liquidations and
does not price them. Two `eth_call`s close that: `decimals()` on the debt token and
`getAssetPrice()` on the Aave oracle. Then the daily line becomes "recovered X USDC",
computed, not invented. A dollar figure a human can act on is the difference between
a log and a business.

**B3. A keeper economics guard.** The relay already reads gas. Add the rule: do not
send a liquidation if the gas cost is more than a set share of the bonus. This turns
"the keeper is running" into "the keeper only spends when it gains". It lives in the
keeper, but the gas number comes from here.

**B4. Cut the read cost (A7).** Cheap to do, and it keeps the free plan honest.

**B5. Make a broken keeper red (A4, A5).** A silent failure is lost income.

**B6. Watch the engine, not only the heartbeat.** The heartbeat only exists if the
keeper posts it. The engine has been offline since 2026-11-30, and a watchdog that
waits for a beat from a dead keeper cannot tell "quiet" from "dead". Read the newest
`heartbeats` row in Supabase instead, through the edge function that already exists.

**B7. The label line in the daily report.** `label_health` returns one row now. The
report body still does not print it. That is the open half of the last request.

**B8. A report test (A3).** One test file, two records. It is the only thing that
stops A1 from coming back.

## 4. What I could not check

- The engine, the keeper and the canon cells: not in this workspace.
- The reader that writes `Chronos Daily Reports`: not in any repo I can reach, so
  B7 and the unlabelled count in that document stay open.
- Supabase row level security on the trading tables: outside this folder.
- The live Worker: I cannot deploy it. All checks here run on the source.
