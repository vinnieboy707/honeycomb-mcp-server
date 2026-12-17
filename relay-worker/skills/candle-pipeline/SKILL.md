---
name: candle-pipeline
description: Change, debug or explain the hourly candle job in relay-worker, from the pool pick to the stored row and the mailbox line. Use when a candle is missing, a pick is reused, a row has no swaps or the wrong hour, when you touch candleRun, hunterPicks, poolMeta, poolCandle, priceScaled or the /candles route, or when someone asks why an hour has no row. Use it even when the user only says "the candles stopped" or "this pool has no data".
---

# Candle pipeline

One run, one hour, one row per pool. The run reads. It never writes a number it did
not compute.

## The order of a run

1. **The clock.** `eth_getBlockByNumber("latest")` gives the head. The hour is the last
   full hour from the chain timestamp, not from the Worker clock. No head block means no
   hour: write one `candle pick <hour> rpc_failed: <reason>` line and stop.
2. **The blocks.** `blockNear(end - 1, ...)` and `blockNear(hour, ...)`. `blockNear`
   learns the block rate from the chain and must land within 2 seconds in 4 tries.
   A miss throws. A candle must never carry the wrong hour.
3. **The pick.** `hunterPicks` copies the hunter rules: Dexscreener search `USDC base`,
   liquidity at or over `HUNTER_MIN_LIQUIDITY`, 24 hour volume at or over
   `HUNTER_MIN_VOLUME`, GeckoTerminal deepest pool where the token is the base, and
   that pool must be the pair Dexscreener showed. At most `CANDLE_MAX_POOLS` pools,
   so one run stays under the 50 subrequest limit of the free plan.
4. **The fallback.** A failed Dexscreener pick request reads `pick:last`. The row then
   holds `pick: "reused"` and `pickStoredAt`, and its line ends `reused pick`.
   A GeckoTerminal lookup that fails for one candidate is refused as
   `source_unavailable`; the run continues with the other candidates. When no pick
   passes, the run writes `candle pick <hour> none: <reasons>` and no row.
   A live pick with fewer pools than the stored pick does not replace it: the fuller
   pick stays, and the pool the live pick missed still gets its row from the stored
   pick. The series must not shrink and must not have a hole.
5. **The metadata.** `poolMeta` reads token0, token1, decimals and fee once, keeps them
   under `poolmeta:<address>` for 90 days. USDC must be one side. The base must be the
   picked token. A pool that does not answer `token0` is not a concentrated pool.
6. **The candle.** `poolCandle` reads `Swap` logs in 6000 block chunks, at most 6. A
   wider window is cut to the newest 6 chunks and the row says `cut: true`. Logs are
   sorted by block, then log index. Open, high, low and close come from
   `priceScaled(word 2)`, that is the pool `sqrtPriceX96`, not an oracle. Volume is the
   sum of the quote side amount, which is `int256`, so it goes through `signedWord`.
7. **The write.** Read `candle:<hour>:<pool>` first. If a value is there, write nothing
   and say `already stored`. Then `put` with `CANDLE_TTL` (90 days) and one mailbox
   line at level `info`.

## Hard rules

- No half candle. A failed chunk throws, and the run stores no row for that pool.
- No second row for one hour. The read before the write is the only guard. Keep it.
- No invented number. No USD value, no oracle quote, no fill for a quiet hour.
- A quiet pool is not an error: `no swaps` and no row. A broken pool is a `warn`.
- Every failure line names the pool, the hour and the reason. A line without a reason
  is a bug. A damaged `poolmeta`, failed fee read, malformed swap log, non-list log
  answer, or failed `pick:last` read/write logs its reason and appears in the candle
  note (`warnings:`, `skipped N`, `store_failed`, `rpc_failed`).
- The note is saved before any push. A failed push never loses a line.

## When you change this code

Run `node test/fake-kv.test.mjs`. The candle sections drive the fake RPC and the fake
sources through: reuse on a failed pick, the short pick guard, a key that is already
there, no swaps, an hour with no head block, and the `/candles` reader. Add a check
for each new branch in the same commit, or the claim has no proof. See
`skills/test-harness/SKILL.md`.

If a frozen constant must change (the cron, a key prefix, the pool cap, a hunter host or
a floor), follow `skills/rules-and-claims/SKILL.md`. The contract check fails until you
do.
