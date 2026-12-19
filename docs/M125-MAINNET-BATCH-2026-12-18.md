# m125 mainnet-first flash-loan attempt batch under the live gas + $0.01 floor (2026-12-18)

Rule: the live profit floor is `net_usd + 1e-9 >= gas_usd + l1_fee_usd + minProfitOverGasUsd` with `minProfitOverGasUsd = 0.01` (`aave-keeper-base` `policy.json`, `src/profit-floor.ts`, called from `src/policy.ts`). This replaces the m124 script check `net_usd >= 0.01`, which ignored gas and the L1 fee. Read-only: no key, no send, no money moved, no cap or policy value change, no secret change, no Supabase write.

## Fresh mainnet state

- Block **26657444**, hash `0xf0c9a65d4773605ca9612edce147f377c8b0d6c165897c4a151d4e6d10e2da5d`, time `2026-12-18T13:09:59Z` / `2026-12-18T05:09:59-08:00`, read `2026-12-18T13:10:10.736Z` / `2026-12-18T05:10:10.736-08:00`; source `https://etherscan.io/block/26657444`.
- Gas **0.10529462 gwei** = **$0.17694873085572238** at WETH `$1,436.9148`, 1,169,527 gas units, read `2026-12-18T13:10:12.911Z` / `2026-12-18T05:10:12.911-08:00`. L1 fee $0. Live floor = **$0.18694873085572236** per attempt.
- Pool depth: weETH/WETH 0.01% `$2,945,685.63`; wstETH/WETH 0.01% `$3,110,008.48`; weETH/WETH 0.05% `$6,968,166.88`; factory pools matched. Balancer flash fee 0 bps (Aave alt 5 bps). Protocol fees: weETH 1000 bps, wstETH 2000 bps. Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`: `minProfitBps` = 10, paused false, swap router allowed; allowlist weETH/WETH 0.01% true, wstETH/WETH 0.01% true, weETH/WETH 0.05% false.
- Script: `buffy-workspace/scripts/run-m125-mainnet-batch.py`, commit `d94590bbc4bd7ba4a8c22b92007a99890031cecb`, sha256 `f7e7e54fd76b16441eae82d97cd113edf902b7cd15bae4887e4fba3d5a9e97a2`; raw result `plans/m125-mainnet-batch-raw.json`, merged result `plans/m125-mainnet-batch.json`, log rows in `plans/attempts-log.jsonl`.

## Attempts (16; all REFUSE, 0 pass, 0 money made)

`gross_profit_usd` is the protocol-fee-adjusted bonus minus the quote-out shortfall; `bonus_after_protocol_usd` is the protocol-fee-adjusted bonus; `swap` is the swap fee; `net_bps = net_usd / size_usd * 10000`. Gas cap is 0.05 gwei, `MAX_TRADE_USD` is $50. All quotes use fresh pool state at block 26657444; quote times are UTC and PT.

| id | route | size | quote UTC | quote PT | gross $ | swap $ | gas $ | L1 $ | net $ | net bps | floor $ | clears floor | result |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| m125-e01 | weETH/WETH 0.01% | $25 | 13:10:54.223Z | 05:10:54.223-08:00 | 0.199083 | 0.002500 | 0.176949 | 0 | -0.232244 | -92.90 | 0.186949 | no | REFUSE |
| m125-e02 | weETH/WETH 0.01% | $50 | 13:10:54.467Z | 05:10:54.467-08:00 | 0.398164 | 0.005000 | 0.176949 | 0 | -0.110593 | -22.12 | 0.186949 | no | REFUSE |
| m125-e03 | weETH/WETH 0.01% | $75 | 13:10:54.771Z | 05:10:54.771-08:00 | 0.597244 | 0.007500 | 0.176949 | 0 | +0.011055 | +1.47 | 0.186949 | no | REFUSE |
| m125-e04 | weETH/WETH 0.01% | $100 | 13:10:55.026Z | 05:10:55.026-08:00 | 0.796322 | 0.010000 | 0.176949 | 0 | +0.132699 | +13.27 | 0.186949 | no | REFUSE |
| m125-e05 | weETH/WETH 0.01% | $150 | 13:10:55.288Z | 05:10:55.288-08:00 | 1.194474 | 0.015000 | 0.176949 | 0 | +0.375978 | +25.07 | 0.186949 | yes | REFUSE |
| m125-e06 | weETH/WETH 0.01% | $200 | 13:10:55.752Z | 05:10:55.752-08:00 | 1.592619 | 0.020000 | 0.176949 | 0 | +0.619244 | +30.96 | 0.186949 | yes | REFUSE |
| m125-e07 | wstETH/WETH 0.01% | $25 | 13:10:56.011Z | 05:10:56.011-08:00 | 0.172521 | 0.002500 | 0.176949 | 0 | -0.258799 | -103.52 | 0.186949 | no | REFUSE |
| m125-e08 | wstETH/WETH 0.01% | $50 | 13:10:56.294Z | 05:10:56.294-08:00 | 0.345042 | 0.005000 | 0.176949 | 0 | -0.163701 | -32.74 | 0.186949 | no | REFUSE |
| m125-e09 | wstETH/WETH 0.01% | $75 | 13:10:56.575Z | 05:10:56.575-08:00 | 0.517562 | 0.007500 | 0.176949 | 0 | -0.068603 | -9.15 | 0.186949 | no | REFUSE |
| m125-e10 | wstETH/WETH 0.01% | $100 | 13:10:56.911Z | 05:10:56.911-08:00 | 0.690083 | 0.010000 | 0.176949 | 0 | +0.026495 | +2.65 | 0.186949 | no | REFUSE |
| m125-e11 | wstETH/WETH 0.01% | $150 | 13:10:57.182Z | 05:10:57.182-08:00 | 1.035123 | 0.015000 | 0.176949 | 0 | +0.216689 | +14.45 | 0.186949 | yes | REFUSE |
| m125-e12 | wstETH/WETH 0.01% | $200 | 13:10:57.624Z | 05:10:57.624-08:00 | 1.380163 | 0.020000 | 0.176949 | 0 | +0.406882 | +20.34 | 0.186949 | yes | REFUSE |
| m125-e13 | weETH/WETH 0.05% | $25 | 13:10:57.873Z | 05:10:57.873-08:00 | 0.185748 | 0.012500 | 0.176949 | 0 | -0.255538 | -102.22 | 0.186949 | no | REFUSE |
| m125-e14 | weETH/WETH 0.05% | $50 | 13:10:58.161Z | 05:10:58.161-08:00 | 0.371495 | 0.025000 | 0.176949 | 0 | -0.157181 | -31.44 | 0.186949 | no | REFUSE |
| m125-e15 | weETH/WETH 0.05% | $75 | 13:10:58.434Z | 05:10:58.434-08:00 | 0.557241 | 0.037500 | 0.176949 | 0 | -0.058824 | -7.84 | 0.186949 | no | REFUSE |
| m125-e16 | weETH/WETH 0.05% | $100 | 13:10:58.731Z | 05:10:58.731-08:00 | 0.742987 | 0.050000 | 0.176949 | 0 | +0.039530 | +3.95 | 0.186949 | no | REFUSE |

Read time for every row: `2026-12-18T13:10:xxZ` / `05:10:xx-08:00`, recorded per row in the raw and merged JSON and in `attempts-log.jsonl`.

Blockers: every row is above the 0.05 gwei gas cap (`0.10529462 gwei`). Rows e03, e04, e05, e06, e09, e10, e11, e12, e15, e16 are over the $50 cap; e01..e04, e07..e10, e13..e16 are below the live floor; e13..e16 fail the allowlist (weETH/WETH 0.05% false). Rows e05, e06, e11, e12 clear the live floor and all other non-cap rules at their stated size, but gas is above cap and size is over the $50 cap, so they are REFUSE. Rows e03, e04, e10 and e16 clear `net >= $0.01` alone but fail the real gas + L1 + $0.01 floor.

## Failed-attempt audits and code change

All 16 attempts have `result=fail` and a complete `failed_attempt_audit` in `attempts-log.jsonl`. The code change is in `vinnieboy707/aave-keeper-base` commit **`db13242422958df1bafeb4d1499e77dbc1dca4ff`** (tree `632857aaadc0d805af7841f2f24cf289a286cd5a`), file `src/attempts.ts`: `M125_BATCH_GUARDS` G-E01..G-E16 and `mainnetCurrentFloorGate`, using `profitFloorVerdict` and `requiredNetProfitUsd` from `src/profit-floor.ts`. Tests: `tests/attempt.test.ts` (`node --import tsx --test tests/attempt.test.ts`: 34 pass, 0 fail after the m138 follow-up; 27 pass at the m125 commit). Every m125 guard G-E01..G-E16 now has its own test. Follow-up m138 commit `64e8124d01b061362363c8363949c694a4e7bf12` adds dedicated tests for G-E04, G-E05, G-E06, G-E10, G-E11, G-E12 and G-E16; each test asserts the guard code, attempt id, route, size, requirement and the gate refusals. Red proof for each of those seven: changing the guard `code` in `M125_BATCH_GUARDS` to `G-BROKEN` makes that attempt's test fail (`AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` actual `'G-BROKEN'` expected its guard code; 1 test failed, exit 1); restored, 34 pass. Earlier floor red proof: disabling `if (!floor.ok) reasons.push(floorReason);` in `mainnetCurrentFloorGate` makes the test fail (`AssertionError [ERR_ASSERTION]: The input did not match the regular expression /below the profit floor/`; 1 fail, 26 pass at m125); restored. Mutations `m125 current-floor gate accepts a net below gas plus L1 plus one cent` and the seven guard-code breaks `m125 guard G-E04/G-E05/G-E06/G-E10/G-E11/G-E12/G-E16 loses its code` are added to `scripts/mutation-check.mjs` (115 total); red-proof rows added to `docs/TEST-RED-PROOFS.md` (159 rows). The m124 correction is pinned by the test `m125 floor uses net >= gas + L1 + $0.01, not net >= $0.01 (m124 correction)`.

| attempt | guard | cause (why it lost or made nothing) | code change and test |
| --- | --- | --- | --- |
| m125-e01 | G-E01 | $25 notional: fixed gas+revert $0.353897 and 30 bps slippage $0.074928 exceed the $0.222993 bonus and $0.023910 quote-out shortfall; net -$0.232244 (-92.90 bps) | refuse $25 when fixed costs exceed bonus + shortfall; record `floorBreakEvenSizeUsd`; test `m125-e01 G-E01 refuses $25 weETH where fixed gas and slippage exceed the bonus` |
| m125-e02 | G-E02 | $50 at 0.105295 gwei: gas $0.176949 + revert $0.176949 + slippage $0.149857 exceed bonus $0.445986 + shortfall $0.047822; net -$0.110593 (-22.12 bps) | refuse $50 when net negative and above `maxGasGweiForFloor`; test `m125-e02 G-E02 refuses $50 weETH at 0.105295 gwei and records max gas for the live floor` |
| m125-e03 | G-E03 | net +$0.011055 clears one cent alone but is below the $0.186949 live floor; over $50 cap by $25 and over 0.05 gwei gas cap | refuse when one cent alone is cleared but live floor/cap/gas cap fail; test m125 floor correction test |
| m125-e04 | G-E04 | net +$0.132699 below $0.186949 live floor; $50 over cap and gas above cap | guard G-E04 refuses floor/cap/gas with no send; test `m125-e04 G-E04 refuses $100 weETH below the live floor, above the gas cap and over the $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e05 | G-E05 | net +$0.375978 clears $0.186949 floor, but gas 0.105295 > 0.05 gwei and size $100 over cap | guard G-E05 refuses floor-clearing size blocked by gas cap and $50 cap; test `m125-e05 G-E05 refuses $150 weETH that clears the live floor but fails the gas cap and $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e06 | G-E06 | net +$0.619244 clears floor, but gas 0.105295 > 0.05 gwei and size $150 over cap | guard G-E06 refuses floor-clearing size blocked by gas cap and $50 cap; test `m125-e06 G-E06 refuses $200 weETH that clears the live floor but fails the gas cap and $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e07 | G-E07 | $25 wstETH: 20% protocol fee cuts bonus to $0.198413; fixed gas+revert $0.353897 + slippage $0.074922 exceed bonus + $0.025892 shortfall; net -$0.258799 (-103.52 bps) | refuse when 20% fee cuts bonus below fixed costs; test `m125-e07 G-E07 refuses $25 wstETH where the 20% protocol fee cuts the bonus` |
| m125-e08 | G-E08 | $50 wstETH at 0.105295 gwei: 20% fee bonus $0.396825; gas+revert $0.353897 + slippage $0.149845 exceed bonus + $0.051784 shortfall; net -$0.163701 (-32.74 bps) | refuse high-gas negative net after protocol fee; record gas cap and loss share; test `m125-e08 G-E08 refuses $50 wstETH at high gas after the 20% protocol fee` |
| m125-e09 | G-E09 | $75 wstETH is $25 over cap; 20% fee bonus $0.595238 and gas+revert $0.353897 + slippage $0.224767 give net -$0.068603 (-9.15 bps) | refuse over-cap negative net; record `overCapByUsd` and loss; test `m125-e09 G-E09 refuses $75 wstETH that is over cap and loss-making` |
| m125-e10 | G-E10 | net +$0.026495 clears one cent alone but below $0.186949 floor; $50 over cap and gas above cap | guard G-E10 refuses one-cent-only clearance; test `m125-e10 G-E10 refuses $100 wstETH that clears one cent alone but fails the live floor, gas cap and $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e11 | G-E11 | net +$0.216689 clears $0.186949 floor, but gas 0.105295 > 0.05 gwei and $100 over cap | guard G-E11 refuses floor-clearing size blocked by gas cap and $50 cap; test `m125-e11 G-E11 refuses $150 wstETH that clears the live floor but fails the gas cap and $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e12 | G-E12 | net +$0.406882 clears $0.186949 floor, but gas 0.105295 > 0.05 gwei and $150 over cap | guard G-E12 refuses floor-clearing size blocked by gas cap and $50 cap; test `m125-e12 G-E12 refuses $200 wstETH that clears the live floor but fails the gas cap and $50 cap`; guard-code red proof fails 1 test; no net loss |
| m125-e13 | G-E13 | $25 non-allowlisted 5 bps pool: 5 bps swap fee $0.012500, gas+revert $0.353897 call costs exceed bonus; net -$0.255538 (-102.22 bps); allowlist false | refuse non-allowlisted 5 bps pool when fee and gas make net negative; test `m125-e13 G-E13 refuses the non-allowlisted 5 bps pool at $25 where fee and gas make net negative` |
| m125-e14 | G-E14 | $50 non-allowlisted 5 bps pool: swap fee $0.025000 and gas+revert $0.353897 + slippage $0.149777 exceed bonus $0.445986 + shortfall $0.074491; net -$0.157181 (-31.44 bps); allowlist false | refuse non-allowlisted 5 bps pool at $50; test `m125-e14 G-E14 refuses the non-allowlisted 5 bps pool at $50 where fee and gas make net negative` |
| m125-e15 | G-E15 | $75 over cap, non-allowlisted 5 bps pool: swap fee $0.037500 and gas+revert $0.353897 + slippage $0.224665 exceed bonus $0.668979 + shortfall $0.111738; net -$0.058824 (-7.84 bps) | refuse over-cap non-allowlisted 5 bps pool with negative net; test `m125-e15 G-E15 refuses $75 on the non-allowlisted 5 bps pool over cap with a negative net` |
| m125-e16 | G-E16 | net +$0.039530 below $0.186949 floor; $50 over cap, gas above cap, allowlist false | guard G-E16 refuses non-allowlisted pool below live floor; test `m125-e16 G-E16 refuses $100 on the non-allowlisted 5 bps pool below the live floor and over both caps`; guard-code red proof fails 1 test; no net loss |

## Fresh m100 route re-measurement

Quoter: `honeycomb-mcp-server/relay-worker/scripts/quoter-preflight.mjs`, commit `6640452dab69f0f43f9f46cda2ddd8927be689a1`, sha256 `66790aa00a0a470185e71a7b3702ac1c99d5ef81e58d7f1ec56b1b9b6c9487c6`; runner `buffy-workspace/scripts/recheck-m100-routes.mjs`; result `plans/m125-m100-requotes.json` (`generated_utc` `2026-12-18T13:09:58.xxxZ` / PT `05:09:58.xxx-08:00`). All 8 m100 routes at $50, fresh quotes, all REFUSE, 0 clear the live floor. Quote times listed in UTC (PT = UTC-8).

| route | chain | block | quote UTC | net $ | net bps | swap $ | gas $ | L1 $ | floor $ | clears |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| a01 WETH>USDC | arbitrum | 534474657 | 13:09:57.186Z | -0.185317 | -37.06 | 0.025000 | 0.003979 | 0.000017 | 0.013997 | no |
| a02 WETH>WBTC | arbitrum | 534474657 | 13:09:57.341Z | -0.185522 | -37.10 | 0.025000 | 0.003961 | 0.000017 | 0.013979 | no |
| a03 ARB>WETH | arbitrum | 534474657 | 13:09:57.544Z | -0.175077 | -35.02 | 0.025000 | 0.003891 | 0.000017 | 0.013908 | no |
| a05 cbBTC>cbZEC | base | 72045110 | 13:09:57.784Z | -0.568236 | -113.65 | 0.524750 | 0.001566 | 0.000001 | 0.011567 | no |
| a06 cbBTC>WETH | base | 72045111 | 13:09:57.965Z | -0.091181 | -18.24 | 0.025000 | 0.000743 | 0.000001 | 0.010744 | no |
| a07 WETH>cbBTC | base | 72045112 | 13:09:58.134Z | -0.262494 | -52.50 | 0.025000 | 0.000805 | 0.000001 | 0.010806 | no |
| a08 WETH>USDC | base | 72045113 | 13:09:58.320Z | -0.305788 | -61.16 | 0.150000 | 0.000629 | 0.000001 | 0.010630 | no |
| a09 cbBTC>USDC | base | 72045114 | 13:09:58.498Z | -0.152891 | -30.58 | 0.025000 | 0.000690 | 0.000001 | 0.010691 | no |

## Old m100, m111 and m116 routes against the live floor

Checked from the recorded rows in `plans/attempts-log.jsonl` (rows 1-22), with each row's own recorded gas and L1 fee: `floor = gas_usd + l1_fee_usd + 0.01`. Result in `plans/m125-old-routes-floor-check.json`: **5 of 22 clear the live floor**, all from m116; **0 of 9 m100, 0 of 3 m103, 0 of 3 m111, 5 of 7 m116** clear. The 5 clears (m116-d02, d03, d04, d06, d07) were recorded at 05:04-05:05Z with gas about 0.069-0.077 gwei; all were blocked at the time by the old 30 bps/floor/cap/allowlist rules and none is a live send. m100-a04 (+$0.075419 vs floor $0.094305), m111-c01 (+$0.083113 vs $0.090458), c02 (+$0.034894 vs $0.090458), c03 (+$0.032827 vs $0.090458), m116-d05 (+$0.041428 vs $0.087183) and m116-d01 (negative) fail the live floor. The fresh 13:09Z m100 re-quotes above fail for all 8 routes.

## m124 correction

m124 reported 2 of 16 clearing under `net >= $0.01`. The live rule is `net >= gas + L1 + $0.01`: at m124 gas $0.078159 the floor was $0.088159, so its $50 weETH net +$0.083281 and wstETH net +$0.039456 did **not** clear. This correction is recorded in `FLOOR-GAS-PLUS-CENT-2026-12-18.md` and pinned by the m125 floor test.

## Provenance and limits

- Code: `vinnieboy707/aave-keeper-base` commit `db13242422958df1bafeb4d1499e77dbc1dca4ff`.
- Logs/results: `vinnieboy707/buffy-workspace` `plans/attempts-log.jsonl` (38 rows; validator `38 rows, 38 failed, 0 passed, 0 errors`; `--self-test`: 8 pass), `plans/m125-mainnet-batch.json`, `plans/m125-mainnet-batch-raw.json`, `plans/m125-m100-requotes.json`, `plans/m125-old-routes-floor-check.json`.
- No real send, no key, no money moved, no cap or policy change, no Supabase write. n=1 fresh mainnet block (batch) and n=1 fresh quote per m100 route. Gas and spreads move; any future send needs a fresh quote, the vote and Chenzo's yes for that exact cart and total.
