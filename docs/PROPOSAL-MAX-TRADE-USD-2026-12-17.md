# Proposal: raise `MAX_TRADE_USD` from 50 to 100

- Status: **draft proposal package, ready for a vote. No live change made.** No constant, code, contract or test was changed by this document.
- Date: 2026-12-17 (UTC).
- Target: `MAX_TRADE_USD` in `relay-worker/src/intent-gate.js` and the frozen `trading.caps` row in `relay-worker/contract.json`.
- Change class: rule change to a frozen cap. It needs the vote in the last section before anyone edits the cap.
- Evidence: `docs/ROUTE-MEASURE-2026-12-17.md`, section "Hottest account — exact break-even size on the 0.01% path (19:51 UTC)", committed at `75f5df4f6ea0191e73992a715a653fcaada49ac4`.

## Values

| Cap | Old value | Proposed value | Change |
| --- | --- | --- | --- |
| `MAX_TRADE_USD` | 50 | **100** | Raise |
| `MIN_EDGE_BPS` | 30 | 30 | None |
| `MAX_TRADE_USD_CEILING` | 1000 | 1000 | None |

The old value is `50` USD. The proposed value is `100` USD. The 30 bps net edge floor and the 1000 USD ceiling stay as they are. `100 <= 1000`, so the cap-ceiling check still passes.

## Why this value: the measured facts

All numbers below come from a fresh read-only run on Ethereum mainnet at pinned block **26652269** through `https://eth.drpc.org`, from **2026-12-17T19:51:42.350Z to 19:51:43.719Z UTC**. Scope: read-only. No keys, no signatures, no sends, no money moved. **0 FAILED, 0 excluded.**

- Block: **26652269**, hash `0x0a8dce945f610770047e719f51dc213be037673863ebebff53c8d3e84e9ed40a`, timestamp 2026-12-17T19:51:35.000Z, base fee 204,383,433 wei (0.204383433 gwei), read 2026-12-17T19:51:42.580Z. Source: https://etherscan.io/block/26652269.
- Pool: `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee 100 (**1 bp**), token0 WETH, token1 weETH, liquidity `519117980724812657131062`, `sqrtPriceX96` `75209424028648229868050664428`, tick -1042, balances 464.472464551507003775 weETH / 1534.082139722117538521 WETH, `allowedPath` true (path hash `0xd7e1ad3e4ff7fe13935450b10c3f4c4540476b2e98e012b869798137762f71e8`, FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`), all at block 26652269, read 2026-12-17T19:51:42.945Z. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path at block 26652269. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, weETH **$1,653.2982091** (read 2026-12-17T19:51:42.751Z) and WETH **$1,488.43969495** (read 2026-12-17T19:51:42.849Z), at block 26652269. Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Gas: `eth_gasPrice` = 204,398,410 wei = **0.20439841 gwei**, read 2026-12-17T19:51:42.693Z. Gas units **1,169,527** are carried from the same-block 17:16 read. Gas cost = 1,169,527 × 204,398,410 wei × $1,488.43969495 = **$0.35581070420711352595604650** per liquidation.
- Account terms: e-mode 1 bonus 10100 bps and protocol fee 1000 bps give bonus after protocol = **90000/1009 bps**. Flash fee is 0 (Balancer V2).
- Net formula: `net = size × (9/1009 − 1/10000) − size × priceImpactBps / 10000 − gas`; net edge bps = `net / size × 10000`. Price impact = `(spotOut − quotedWethOut) / spotOut × 10000` at the same block, with `spotOut` after the 1 bp pool fee.

Exact smallest trade size that clears each target floor after swap cost and gas, at block 26652269:

| Target floor (bps) | Smallest clearing size (USD) | weETH in | WETH out | Price impact (bps) | Net edge (bps) | Quote read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 30 | **61.13956327280502767475864780** | 0.036980360189277258 | 0.041033854543135811 | 0.000750358699246128 | 30.000000000000164794 | 2026-12-17T19:51:43.185Z |
| 50 | **93.15371846333911309461811770** | 0.056344171880551947 | 0.062520171534992563 | 0.001143264631429168 | 50.000000000000080727 | 2026-12-17T19:51:43.340Z |
| 75 | **269.67787607845920958254310290** | 0.163115083893584319 | 0.180994421876304141 | 0.003309724140410271 | 75.000000000000024214 | 2026-12-17T19:51:43.448Z |

Each row is the smallest weETH input in 1 wei steps that clears the floor. The previous wei row is one wei less and does not clear:

- 30 bps previous wei size `$61.13956327280502602146043870` gives `29.999999999999946231 bps`.
- 50 bps previous wei size `$93.15371846333911144131990860` gives `49.999999999999937633 bps`.
- 75 bps previous wei size `$269.67787607845920792924489380` gives `74.999999999999974939 bps`.

Both the threshold and the previous wei quote were checked with a real QuoterV2 call. The exact same-tick integer formula matched the real quote to 0 wei.

Reference quote at the current cap:

- **$50**: actual **49.99999999999999967443684320**, weETH in 0.030242577972196752, WETH out 0.033557530433309668, price impact 0.000613644152515475 bps, net **$0.085172352448238859**, net edge **17.034470489647771931 bps**, clears 30: **No** (read 2026-12-17T19:51:43.562Z).

So at the current cap of 50, the gate can allow a trade only up to $50, and the $50 quote gives 17.03 bps, below the 30 bps floor. At block 26652269, **no allowed size clears**. The cap must be at least **$61.13956327280502767475864780** to allow any size that clears the 30 bps floor.

## Fresh profit table for the cap decision (21:47 UTC)

This section is a fresh read-only run at pinned block **26652848** through `https://cloudflare-eth.com`. It uses the same method as m16/m25: exact local Uniswap V3 same-tick math from the same-block pool state, with a real QuoterV2 `quoteExactInput` call at the same block for every size (0 wei difference). Scope: read-only. No keys, no signatures, no sends, no money moved. **0 FAILED, 0 excluded.**

- Block: **26652848**, hash `0xe00bdfef23826747d5fa9eec32d2d8a3323d7d9e310b78e79aaccc056ccf2031`, timestamp 2026-12-17T21:47:47Z, base fee 140,234,981 wei; read 2026-12-17T21:47:52.391Z. Source: https://etherscan.io/block/26652848.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, weETH **$1,650.91687033** (read 2026-12-17T21:47:52.509Z) and WETH **$1,486.27910000** (read 2026-12-17T21:47:52.783Z). Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Pool: `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee 100 (1 bp), token0 WETH, token1 weETH, `sqrtPriceX96` `75207961953443219389339558023`, tick -1042, liquidity `519117980724812657131062`; pool reads 2026-12-17T21:47:53.070Z to 21:47:53.826Z. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path at block 26652848. Quote reads: $50 21:47:54.137Z; $61.14 21:47:54.449Z; $100 21:47:54.532Z; $500 21:47:54.796Z; $1,000 21:47:57.387Z. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e.
- Fresh gas price: `eth_gasPrice` = **140,247,283 wei = 0.140247283 gwei**, read 2026-12-17T21:47:54.098Z via `https://cloudflare-eth.com`. Gas units **1,169,527** are carried from the earlier 17:16 read, as in m16/m25. Gas cost = 1,169,527 × 140,247,283 wei × $1,486.27910000 = **$0.24378393325455443485310000** per liquidation.
- Same terms and formula as m16/m25: e-mode 1 bonus 10100 bps and protocol fee 1000 bps give bonus after protocol **90000/1009 bps**; pool fee **1 bp**; flash fee **0** (Balancer V2); floor **30 bps**. `net = size × (9/1009 − 1/10000) − size × priceImpactBps / 10000 − gas`; net edge bps = `net / size × 10000`. Size is the USD value of weETH sold at the same-block Aave oracle price. The weETH input for each target USD is `floor(target × 1e26 / weETH price)` wei, so actual size is slightly below the target. Values below are truncated, not rounded.

| Target size | Actual size (USD) | weETH in | WETH out | Bonus after protocol (USD) | Pool fee (USD) | Impact cost (USD) | Gas (USD) | Net profit after swap cost and gas (USD) | Net edge (bps) | Clears 30 bps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 49.99999999999999944586347984 | 0.030286200897568848 | 0.033607241596525639 | 0.445986124876114960 | 0.004999999999999999 | 0.000003072706202090 | 0.24378393325455443485310000 | **0.197199118915358435** | 39.439823783071687548 | **Yes** |
| $61.14 | 61.13999999999999877033526171 | 0.037033966457547187 | 0.041094934461560579 | 0.545351833498513368 | 0.006113999999999999 | 0.000004594432665678 | 0.24378393325455443485310000 | **0.295449305811293255** | 48.323406249802626976 | **Yes** |
| $100.00 | 99.99999999999999889172695968 | 0.060572401795137696 | 0.067214479062444348 | 0.891972249752229920 | 0.009999999999999999 | 0.000012290824047520 | 0.24378393325455443485310000 | **0.638176025673627965** | 63.817602567362797216 | **Yes** |
| $500.00 | 499.99999999999999941138540939 | 0.302862008975688483 | 0.336072230088035863 | 4.459861248761149647 | 0.049999999999999999 | 0.000307270450108162 | 0.24378393325455443485310000 | **4.165770045056487051** | 83.315400901129741119 | **Yes** |
| $1,000.00 | 999.99999999999999882277081878 | 0.605724017951376966 | 0.672144047116063938 | 8.919722497522299295 | 0.099999999999999999 | 0.001229081045109473 | 0.24378393325455443485310000 | **8.574709483222635387** | 85.747094832226353974 | **Yes** |

**Plain result:** at block 26652848 and fresh gas price 0.140247283 gwei, **all five sizes clear the 30 bps floor**: $50.00 (**$0.197199118915358435** net, 39.439823783071687548 bps), $61.14 (**$0.295449305811293255** net, 48.323406249802626976 bps), $100.00 (**$0.638176025673627965** net, 63.817602567362797216 bps), $500.00 (**$4.165770045056487051** net, 83.315400901129741119 bps) and $1,000.00 (**$8.574709483222635387** net, 85.747094832226353974 bps). No size is negative at this block and gas price.

This one-block result differs from the older block 26652269 result because the fresh gas price is **0.140247283 gwei** vs **0.204398410 gwei** there: gas cost falls from $0.35581070420711352595604650 to $0.24378393325455443485310000. The gas price and pool state can move the break-even size up again. The table is **n=1** and does not change the rule, the cap or the floor.

## Why 100

I recommend **`MAX_TRADE_USD = 100`**.

- It is a whole number and easy to set in code, contract, docs and tests. The exact 30 bps break-even is 30 decimal places long and cannot be stored exactly as a JavaScript number.
- It is above the measured 30 bps clearing size **$61.13956327280502767475864780** and above the measured 50 bps clearing size **$93.15371846333911309461811770**.
- It stays far below `MAX_TRADE_USD_CEILING` 1000.
- `MIN_EDGE_BPS` stays 30. Raising the cap does not lower the edge floor. The gate still refuses any quote with net edge below 30 bps, and the quote must still be fresh inside the 15-minute vote window.

The space between $61.13956327280502767475864780 and $100 is **$38.86043672719497232524135220** (policy choice, not a measured safety fact). The space between $93.15371846333911309461811770 and $100 is **$6.84628153666088690538188230** (also a policy choice). I did not measure a loss bound, slippage buffer or safe margin. The only measured fact is the exact break-even table above at block 26652269 and gas price 0.20439841 gwei. That table is one sample at one block (`n=1`), and the break-even size moves with gas price and pool state.

A cap set to exactly $61.13956327280502767475864780 would allow only the smallest clearing wei at that one state. A gas rise or a pool change would push the clearing size above the cap again. The gate check is `if (notionalUsd > MAX_TRADE_USD)`, so a cap equal to the exact size allows that size; the proposal still recommends 100 for the practical reasons above.

## Every file and line that holds the old constant

`50` appears in the code, the frozen contract, the docs and the pinned tests below. Lines that hold `MIN_EDGE_BPS` 30 and `MAX_TRADE_USD_CEILING` 1000 do not change.

| File and line | Current text | Needed change |
| --- | --- | --- |
| `relay-worker/src/intent-gate.js:8` | `export const MAX_TRADE_USD = 50;` | `export const MAX_TRADE_USD = 100;` |
| `relay-worker/src/intent-gate.js:190`, `:192`, `:195` | comment `// (d) The notional must be within the $50 cap.`; `if (notionalUsd > MAX_TRADE_USD) {`; refusal text uses `MAX_TRADE_USD ${MAX_TRADE_USD}` | Update the comment to the new cap. The check and refusal message read the constant, so they need no logic change. |
| `relay-worker/contract.json:76` | `{ "id": "MAX_TRADE_USD", "value": 50 },` | Change value to `100`. Line 73 (`MIN_EDGE_BPS` 30) and line 77 (`MAX_TRADE_USD_CEILING` 1000) stay. |
| `relay-worker/TRADING.md:112` | caps table row: `MAX_TRADE_USD` value 50, reason "small until 30 days of receipts exist" | Change 50 to 100 and state the reason. Line 119 repeats `MAX_TRADE_USD` 50; update it too. Line 109 (`MIN_EDGE_BPS` 30) and line 113 (ceiling 1000) stay. |
| `docs/TRADE-INTENT-EXECUTOR.md:20` | `export const MAX_TRADE_USD = 50;` | Change to 100. Lines 28-29 (constant prose), 94 (rule table row `MAX_TRADE_USD` 50 / `AMOUNT_CAP` above $50) and 306 (`notional above the $50 cap`) also hold 50. Lines 19, 26-27, 93 and 110 name the 30 bps floor and stay. |
| `relay-worker/README.md:255` | prose: `it enforces MIN_EDGE_BPS 30, MAX_TRADE_USD 50, the 15-minute` | Change to `MAX_TRADE_USD` 100. Also add the note of this contract change as `contract.json` requires. |
| `relay-worker/skills/rules-and-claims/SKILL.md:68` | cap list: `` `MAX_TRADE_USD` 50 `` (line 69 holds the ceiling 1000) | Change 50 to 100. |
| `relay-worker/test/intent-gate.test.mjs:108` | `check("MAX_TRADE_USD is 50 and matches contract.json", MAX_TRADE_USD === 50 && caps.MAX_TRADE_USD === 50, ...)` | Pin 100 in all three places. |
| `relay-worker/test/intent-gate.test.mjs:123` | `designDoc.includes("MAX_TRADE_USD = 50")` | Pin `MAX_TRADE_USD = 100`. |
| `relay-worker/test/intent-gate.test.mjs:306`, `:308`, `:310`, `:314` | comment `the $50 notional cap`; check name `above MAX_TRADE_USD 50`; `notionalUsd = 51`; expected text `MAX_TRADE_USD 50` | Update to 100 and raise the over-cap amount to `101`. |
| `relay-worker/test/intent-preflight.test.mjs:53` | `["amount-cap.json", "AMOUNT_CAP", "MAX_TRADE_USD 50"],` | Pin `MAX_TRADE_USD 100`. |
| `relay-worker/test/fixtures/intent-preflight/amount-cap.json:7` | `"amount_usd": "51.00",` | Raise above the new cap (for example `"101.00"`) so the fixture still triggers `AMOUNT_CAP`. |
| `relay-worker/test/quoter-preflight.test.mjs:62-63` | `amountUsd: 51` and check name `refuse: size above $50 cap` | Raise the test size above 100 and update the name to `$100 cap`. |

Notes on files that read the cap and need no value change:

- `relay-worker/scripts/quoter-preflight.mjs:331` reads `MAX_TRADE_USD` from `contract.json`; line 446 compares `amount > c.MAX_TRADE_USD`. No hardcoded 50 exists there. Line 503 prints `MIN_EDGE_BPS 30`, which does not change.
- `relay-worker/test/trading.test.mjs:205` checks only `MAX_TRADE_USD <= MAX_TRADE_USD_CEILING`; `100 <= 1000` passes.
- `docs/ROUTE-MEASURE-2026-12-17.md` is the historical read record. Its tables and lines that name the old cap (for example lines 7, 92, 97, 123, 126, 172, 362, 371, 402-417) stay as the measured record of the old rule. They are not edited by the cap change.
- `relay-worker/README.md:253` holds the example command `node scripts/quoter-preflight.mjs 50 --all`. That is an example trade size, not the cap constant; it can stay.

`relay-worker/skills/rules-and-claims/SKILL.md` says a change to a frozen fact is five edits: the code, the contract, the README line, the reason in the commit message, and 0 fail in the check. `relay-worker/contract.json` says a change there needs a reason in the commit message and a note in `README.md`. The cap-change commit must do all of these.

## Risks

- **Double the per-trade notional.** The largest allowed trade rises from $50 to $100. If a signer later sends a bad trade at the cap, the loss can be up to about twice the old bound. This proposal does not measure a worst-case loss.
- **The cap does not create an edge.** `MIN_EDGE_BPS` stays 30. The gate still refuses any quote whose net edge after all fees and gas is below 30 bps. A $100 trade passes only if its own fresh quote clears 30 bps.
- **One block, one sample.** The break-even sizes are measured at block 26652269 with gas price 0.20439841 gwei. Gas price, pool price and liquidity change. At a higher gas price the first clearing size is larger than $61.13956327280502767475864780.
- **No liquidatable account shown.** The rank 1 account health factor was 1.00068469 at the earlier block 26651497 and was not rechecked at block 26652269. All figures are conditional estimates for a liquidation that could not run at that state. No vote or trade is created by the measurement.
- **One route only.** Only the allowlisted 0.01% weETH/WETH path was measured. The deeper 0.05% pool is not allowlisted and needs an owner `setPathAllowed` transaction before use.
- **No signer and no live enforcement.** The pure gate in `src/intent-gate.js` is not wired to a route, signer or send path. No running process enforces `MAX_TRADE_USD` at a signing boundary today. This change only moves the number in the rule gate, contract, docs and tests.
- **Test and doc drift.** If the cap changes without every pinned line above in the same commit, `test/intent-gate.test.mjs`, `test/intent-preflight.test.mjs`, `test/quoter-preflight.test.mjs` or `test/trading.test.mjs` fails. All edits must land together with a green `sh relay-worker/scripts/gate.sh`.

## Rollback line

To restore the old cap, put these two exact lines back and revert the matching doc and test lines in the same commit:

```js
export const MAX_TRADE_USD = 50;
```

```json
{ "id": "MAX_TRADE_USD", "value": 50 },
```

The first line is `relay-worker/src/intent-gate.js:8`; the second is `relay-worker/contract.json:76`. Equivalently, revert the cap-change commit with `git revert <cap-change-commit>`. With the cap back at 50, the gate refuses any notional above $50 with `AMOUNT_CAP` (`trade notional $<amount> is above MAX_TRADE_USD 50`). The ceiling 1000 and floor 30 stay unchanged in the rollback.

## What vote or approval Chenzo must give before the change is made

No cap value changes until all of this is done:

1. **Chenzo accepts this package and opens a rule proposal.** The proposal targets `MAX_TRADE_USD`, holds `change_hash` = SHA-256 of the exact cap-change patch, and names the old value 50 and the new value 100.
2. **The voting cells pass it by the 75% rule.** `docs/COUNCIL.md` §7 says a change is applied only when at least 75% of voting cells vote yes and no veto is standing. There are 13 voting cells today (12 operational plus 1 external), so the threshold is **10 yes votes** (`ceil(0.75 × 13) = 10`, also computed by `votes_needed("code_change", 13)` in `honeycomb/council.py`). A no, an abstain or no vote all count as not yes.
3. **No veto.** Chenzo holds one vote and an absolute veto. `CELL AUDIT`, `CELL COMPLIANCE` and `CELL MAINT` can also veto today. One veto blocks the change and is not overridden by a larger yes count.
4. **Each voting cell shows its evidence.** A vote without `evidence_log_id` is refused. The evidence is the measurement in `docs/ROUTE-MEASURE-2026-12-17.md` at commit `75f5df4` and the gate result on the exact cap-change patch.
5. **The cap-change commit carries the reason and the README note.** The commit changes the code, contract, docs and tests together, and `sh relay-worker/scripts/gate.sh` exits 0.

The vote gate tables and tally are not built live yet (`docs/QUEUE.md` Q-012 is `queued`; `docs/COUNCIL.md` says the vote gate is not built). Until it is built, the vote must be recorded by the process in `docs/COUNCIL.md` before any person edits the cap. This document makes no change to any constant, code, contract, test or live value. Any later live send still needs its own passed trade vote, a fresh quote inside the 15-minute window, a main VP release, and Chenzo's approval. No signer exists.
