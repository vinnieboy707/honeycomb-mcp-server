# Policy limits on weETH/WETH 0.01% — 2026-12-18

**One-line recommendation to the council:** Keep `MAX_GAS_GWEI` at 0.05 and the live $50 cap; recheck $50 when gas is at or below 0.04155539 gwei, where it clears 30 bps with no rule change — do not loosen both caps for a $0.246997 net trade.

**Plain answer:** At fresh Ethereum mainnet block **26654127** (2026-12-18T02:04:11Z, read 2026-12-18T02:04:21.940Z to 02:04:25.231Z UTC), no size passes the full rule set under the live caps. The $50 size gives **20.286819893130491989 bps** under the full rule set and needs a gas price at or below **0.04155539 gwei** (41,555,390 wei) to clear 30 bps; measured gas was **0.055855432 gwei** (55,855,432 wei), above both that limit and the 0.05 gwei policy cap. The $75 and $100 sizes clear the 30 bps floor at the measured gas (**32.932946450422865407 bps** and **39.255852931869975290 bps**), but both are above the live $50 trade cap and the measured gas is above the 0.05 gwei gas cap. The smallest change that makes the route tradeable at this block is **both** changes: `MAX_TRADE_USD` 50 to **75** and `MAX_GAS_GWEI` 0.05 to at least **0.055855432 gwei** (for example 0.06 gwei). At the measured gas price, the full rule-set net at $75 is **$0.246997098378171488** (32.932946450422865407 bps). No constant or policy was changed here.

- Scope: read-only chain calls. No keys, no signatures, no sends, no money moves, no Supabase write, no code or constant change. **0 FAILED.**
- Values in this note are truncated to 18 decimal places, not rounded. Gas prices in wei and gwei are exact.
- Block: Ethereum chain id 1, block **26654127**, hash `0x7f59ec1f9a35c1f5be46f7cfba50c27de0cf92f5691d691a0b336175b73735ca`, timestamp **2026-12-18T02:04:11Z**, base fee 55,852,631 wei. Block read `2026-12-18T02:04:22.156Z` via `https://cloudflare-eth.com`; second RPC `https://ethereum-rpc.publicnode.com` matched the block hash at `02:04:22.265Z`. Source: https://etherscan.io/block/26654127.
- Pool: Uniswap V3 weETH/WETH 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee **100 (1 bp)**, token0 WETH, token1 weETH, `sqrtPriceX96` `75207195176283528832771409683`, tick -1042, liquidity `519117980724812657131062`. Balances: 1,550.290271867568065194 WETH + 449.868854746543146335 weETH = **$2,976,501.003621676239669581** at the oracle prices (above `MIN_POOL_LIQUIDITY_USD` $100,000). Factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` `getPool` matched at `02:04:23.059Z`; pool reads ran `02:04:23.343Z` to `02:04:23.921Z`. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, weETH **$1,612.7933483** (read `02:04:22.483Z`) and WETH **$1,451.95744818** (read `02:04:22.754Z`). Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH to WETH path at block 26654127. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e. QuoterV2 `quoteExactInputSingle`, local same-tick integer math from the same-block `slot0` and `liquidity`, and a second-RPC path quote all matched the path quote to **0 wei** at all three sizes.
- Gas: `eth_gasPrice` = **55,855,432 wei = 0.055855432 gwei**, read `2026-12-18T02:04:22.483Z` via `https://cloudflare-eth.com`. Gas units **1,169,527** are carried from the earlier 17:16 mainnet read (median of n=8 single-`LiquidationCall` transactions in blocks 26641497 to 26651497), as in the prior notes. Gas cost per charge = 1,169,527 × 55,855,432 wei × $1,451.95744818 = **$0.094848301137969485**. L1 fee = **$0** on mainnet.
- **Total gas cost under the full rule set:** gas is charged twice, once as the network gas cost and once as the revert reserve (gas + L1). Total = 2 × $0.094848301137969485 = **$0.189696602275938971** per trade; it is the same for all three sizes at this block.

## Method

- Rule set from `relay-worker/contract.json` lines 73 to 80: `MIN_EDGE_BPS` 30, `SLIPPAGE_BPS` 30, `MAX_GAS_GWEI` 0.05, `MAX_TRADE_USD` 50, `MAX_TRADE_USD_CEILING` 1000, `MIN_POOL_LIQUIDITY_USD` 100000. Frozen values are unchanged.
- Size: weETH input = `floor(target USD × 1e26 / weETH price raw)` wei; actual size = weETH input wei × weETH price / 1e26, slightly below the target.
- Gross bonus after protocol = actual size × 90000/1009 bps (e-mode category 1 bonus 10100 bps minus liquidation protocol fee 1000 bps). Pool fee = actual size × 1 bp. Price impact = `(same-block spot WETH out after 1 bp fee − quoted WETH out) / spot WETH out × 10000`; impact cost = actual size × price impact.
- Net after swap cost and gas = gross bonus after protocol − pool fee − impact cost − one gas charge.
- 30 bps slippage reserve = quoted WETH output USD × 30/10000. Revert reserve = gas + L1 = one gas charge. Full rule-set net = net after swap cost and gas − 30 bps slippage reserve − revert reserve. Full rule-set net bps = full net / actual size × 10000.
- Maximum gas price for 30 bps = the gas price where full rule-set net equals 0.003 × actual size. With two gas charges, `max gas USD per charge = (gross bonus after protocol − pool fee − impact cost − slippage reserve − 0.003 × actual size) / 2`, then converted to wei with `floor(max gas USD per charge × 1e26 / (1,169,527 × WETH price raw))`.

## Cost breakdown at block 26654127

| Target size | Actual size (USD) | weETH in | WETH out | Gross bonus after protocol (USD / bps) | Pool fee (USD) | Impact cost (USD / bps) | Gas per charge (USD) | Total gas, 2 charges (USD) | 30 bps slippage reserve (USD) | Revert reserve (USD) | Full rule-set net (USD) | Full rule-set net (bps) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 49.999999999999999613 | 0.031002111989551290 | 0.034402357532554825 | 0.445986124876114961 / 89.197224975222993062 | 0.004999999999999999 | 0.000003145371490616 / 0.000629074298123337 | 0.094848301137969485 | 0.189696602275938971 | 0.149852277763032914 | 0.094848301137969485 | **0.101434099465652459** | **20.286819893130491989** |
| $75.00 | 74.999999999999999420 | 0.046503167984326935 | 0.051603534675709372 | 0.668979187314172442 / 89.197224975222993062 | 0.007499999999999999 | 0.000007077085628612 / 0.000943611417148306 | 0.094848301137969485 | 0.189696602275938971 | 0.224778409574433370 | 0.094848301137969485 | **0.246997098378171488** | **32.932946450422865407** |
| $100.00 | 99.999999999999999227 | 0.062004223979102580 | 0.068804710736782142 | 0.891972249752229923 / 89.197224975222993062 | 0.009999999999999999 | 0.000012581485167463 / 0.001258148516746314 | 0.094848301137969485 | 0.189696602275938971 | 0.299704536672423739 | 0.094848301137969485 | **0.392558529318699749** | **39.255852931869975290** |

## Gate result and gas price cap needed for 30 bps

| Target size | Full rule-set net (bps) | Clears 30 bps net | Within live $50 cap | Measured gas 0.055855432 gwei vs MAX_GAS_GWEI 0.05 | Max gas price to clear 30 bps (gwei / wei) | Measured gas vs max gas price |
| --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 20.286819893130491989 | **No** | Yes | Fails (above 0.05) | **0.04155539** / 41,555,390 | Fails (0.055855432 > 0.04155539) |
| $75.00 | 32.932946450422865407 | **Yes** (edge only) | No (above $50) | Fails (above 0.05) | **0.062332392** / 62,332,392 | Clears (0.055855432 <= 0.062332392) |
| $100.00 | 39.255852931869975290 | **Yes** (edge only) | No (above $50) | Fails (above 0.05) | **0.083108933** / 83,108,933 | Clears (0.055855432 <= 0.083108933) |

## Smallest change that makes the route tradeable

- **Cap only: No.** The measured gas price 0.055855432 gwei is above `MAX_GAS_GWEI` 0.05, so every size fails the gas cap even if `MAX_TRADE_USD` is raised. Also, $50 fails the 30 bps floor under the full rule set at 20.286819893130491989 bps.
- **Gas cap only: No.** At $50, the route needs gas at or below 0.04155539 gwei to clear 30 bps at this block. That is below the current gas price 0.055855432 gwei, so a higher gas cap cannot make $50 clear.
- **Both: Yes, and this is the smallest change at this block.** Raise `MAX_TRADE_USD` 50 to **75** and `MAX_GAS_GWEI` 0.05 to at least **0.055855432 gwei** (for example 0.06 gwei). At the measured gas price 0.055855432 gwei, the full rule-set net at $75 is **$0.246997098378171488** per trade (32.932946450422865407 bps). At $100 the net is **$0.392558529318699749** (39.255852931869975290 bps), but $75 is the smaller cap change that clears.
- **No cap change path:** if gas later falls to **0.04155539 gwei or below**, $50 clears 30 bps under the full rule set with the live $50 trade cap and the live 0.05 gwei gas cap. At exactly 0.04155539 gwei the full net at $50 is 30 bps by this threshold calculation.
- **Pending vote P-0001:** the draft raises only `MAX_TRADE_USD` 50 to 100. At block 26654127, a $100 trade would still fail `MAX_GAS_GWEI` 0.05 because measured gas is 0.055855432 gwei.

## Why the 0.05 gwei cap exists

The repo docs state one reason: `relay-worker/TRADING.md` line 111 lists `MAX_GAS_GWEI` start value **0.05** with the reason **"Base is cheap; a spike means something is wrong"**. The value is frozen in `relay-worker/contract.json` line 75. No other reason for the 0.05 value is recorded in the repo docs. The reason is written for Base; the same frozen cap row is used by the route preflight.

## Limits

This is **n=1 at one fresh block**. Gas price, pool price, liquidity and the liquidation account state can move. This check did not recheck any account health factor, sign a transaction or send anything. No vote, proposal row, code or constant was changed. The route still needs a fresh quote inside the 15-minute vote window and all send checks before any money moves; no send exists today.
