# Trading boundary and the arbitrage plan

What this folder records, what a real trader would need, and where the line is between
the two. Read this before anybody adds a quote call, a signer or a key.

The frozen facts of this file live in `contract.json` under `trading`. The check
`test/trading.test.mjs` reads both and fails when they disagree.

## The rule

The relay records. It never moves money.

- `src/index.js` holds no private key and no signing library.
- It never signs a transaction and never sends one. POLICY R3 and the `forbid:*`
  checks hold that.
- It reads. It writes to KV. It raises an alert. That is all.
- A trade needs a different process, a different key store and a different review.

A record tells you what happened. It does not make money. Nobody should read the
candles, the ledger or the heartbeat and think a trade ran.

## The three parts

| Part | Where it runs | Owns | Holds a key |
| --- | --- | --- | --- |
| Watcher | this Worker, Cloudflare free plan | candles, heartbeat, alerts, ledger, `pick:last` | no |
| Quoter | one small server, always on, near the Base RPC | block reads, quotes, cost model, the candidate list | no |
| Signer | the same server, separate process and separate user | nonce, caps, simulate, sign, send, receipt check | yes, a small hot wallet |

The quoter and the signer are **not built**. This file describes the shape they must
have. It does not build them.

## Why the Worker cannot trade

- The candle run is one cron an hour, at minute 7. Arbitrage on Base lives for about
  one block, near 2 seconds. An hourly candle is a record, not a signal.
- The free plan gives 50 subrequests per run and 1000 KV writes a day. Block-level
  polling does not fit.
- Base has one sequencer. Ordering is arrival time, not a tip auction. A cron that
  wakes on a schedule loses the race to a process that is already connected.

So the Worker keeps its one real strength: it runs with no machine on, and it keeps
the history in one place.

## The trading loop

Each step is a rule for the quoter and the signer. None of it runs today.

1. Read everything at one block number. A second read at `latest` mixes two states and
   gives a false spread.
2. Quote with the router's own quote call at that block. A price formula is not a
   quote.
3. Subtract every cost before you look at the edge: two pool fees, gas, the Base L1
   data fee, slippage, and the expected cost of a revert.
4. Set the trade size from the pool depth, then cut it by a safety factor. 0.5 is a
   sane start.
5. Simulate the exact transaction at the same block. A revert here costs nothing.
6. Send once, from one nonce owner. Two senders on one account is the classic way to
   lose money.
7. Read the receipt, then book the result. Store expected and realised side by side,
   in raw token units and wei. Convert with an explicit, dated price. That is R9
   applied to profit: no invented number.

## The caps

The numbers are frozen in `contract.json`. A change to one is a reviewed change, not a
setting. Enforced by: the frozen row and `test/trading.test.mjs` today; by the signer
when it exists.

| Cap | Start value | Why |
| --- | --- | --- |
| `MIN_EDGE_BPS` | 30 | below this, cost noise eats the trade |
| `SLIPPAGE_BPS` | 30 | a wider cap turns a win into a loss |
| `MAX_GAS_GWEI` | 0.05 | Base is cheap; a spike means something is wrong |
| `MAX_TRADE_USD` | 50 | small until 30 days of receipts exist |
| `MAX_TRADE_USD_CEILING` | 1000 | the largest size the check lets a person set |
| `MAX_DAY_LOSS_PCT` | 2 | a share of the float; no override at all |
| `COOLDOWN_AFTER_REVERT_MS` | 60000 | stops a loop that burns gas on a dead pool |
| `MIN_POOL_LIQUIDITY_USD` | 100000 | the same floor the hunter uses |
| `ALLOWED_ROUTERS_MAX` | 3 | never a router you did not read |

Put the caps at the signing boundary. A cap that lives where the trade is chosen is
not a cap. A cap that lives in a config file, with an override flag, is not a cap.

## Ways to earn, in order of new risk

1. **Keeper work and liquidations.** The daily run already reads Aave V3
   `LiquidationCall` on Base and the two keeper balances. Make that keeper real first:
   watch the health factor, act only above a profit threshold, cap the gas, keep one
   nonce owner.
2. **Fee and reward claims.** Claim on a schedule, not on a hunch. Small, bounded and
   easy to check.
3. **Idle balance.** Move unused float to a reviewed vault or lending market. That is
   yield, not arbitrage, and it needs its own audit before the first deposit.
4. **Cross-venue arbitrage.** Base against another chain needs a bridge. Bridge time
   kills the edge. Treat it as a separate strategy, not a setting.

## What is not built

Say it plainly:

- No quoter. No signer. No key. No transaction has been built, signed or sent.
- No profit has been measured. No trade has been simulated.
- The caps above are numbers in a file. No running process reads them yet.
- `test/trading.test.mjs` checks the boundary and the documents. It does not test a
  trade, because there is no trade to test.

## What this plan does not promise

- It does not promise a profit. On a chain with one sequencer, the edge goes to the
  process that is already connected and fastest. A small bot often pays gas to learn
  that.
- Measure for at least 30 days from receipts before you call anything profitable.
  State the window, the sample size and what you could not measure.
- If the honest answer is that there is no edge, that is the job working.

## Before the first live send

All of these come first, and none of them is optional:

- A wallet with a small balance, used for this only. The key sits in a file with mode
  600 or a keystore on the server. Never in this repo, never in chat, never in a log.
- A dry-run mode that is the default, and a live mode that a person must name.
- Per-trade and per-day caps at the signing boundary. No override flag for the daily
  cap.
- An append-only record: intent before, receipt after, at a named block.
- One nonce owner. A stuck transaction is a stop, not a retry storm.
- An alert to `/alert` on every revert, every failed simulation and every cap hit.
- A named address, a named amount and a named target, approved in writing, before the
  first send.

## How to check this file

```
node test/trading.test.mjs
```

Exit 0 means the boundary still holds: the documents and the frozen caps agree, and
the relay code still holds no trading or signing text. Exit 1 names the line that
broke.
