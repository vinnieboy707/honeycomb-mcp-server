# Route measurement — 2026-12-17

**No route clears the 30 bps floor.** All eight reviewed routes on Base and Arbitrum were measured at $50.00 with the real read-only preflight tool. Every route returned **REFUSE**. The closest was Base `WETH>cbBTC` at **-15.7 bps**, then Arbitrum `ARB>WETH` at **-22.9 bps**. No vote is proposed from this run. A route that clears the floor would still need a majority vote of voting cells, main VP oversight, and a fresh quote inside the 15-minute vote window before any send.

- Tool: `relay-worker/scripts/quoter-preflight.mjs` at commit `822afa0e30647e30881a5af468ff4059de82aaa1` (main).
- Command: `node scripts/quoter-preflight.mjs 50 --all` from `relay-worker/`. Exit code: 1.
- Rule set from `relay-worker/contract.json`: `MIN_EDGE_BPS` 30, `MAX_TRADE_USD` $50, `SLIPPAGE_BPS` 30, `MAX_GAS_GWEI` 0.05.
- Sample: **n=1 per route**. Window: **2026-12-17T16:20:30Z to 2026-12-17T16:20:33.691Z UTC** (command start 16:20:30Z; per-route read times are in the table; one block per route).
- Scope: read-only. No keys, no signatures, no sends, no money moved.
- Measurement method: each route read one block, quoted through Uniswap V3 QuoterV2 at that block (pool fees are inside the quote), read each pool `slot0` at the same block for price impact, read token prices from Dexscreener, and subtracted gas, L1, 30 bps slippage and a revert reserve (gas + L1) through the existing `evaluatePreflight` rule set. Base L1 uses the GasPriceOracle `getL1Fee` call with the tool's 160-byte placeholder. Arbitrum splits gas and L1 with NodeInterface `gasEstimateComponents` on the quote calldata. `Net gap` is `edgeUsd` (net value minus notional). `Price impact` is the quoted output against the same-block pool spot output after pool fee.
- This file **replaced** the earlier single-route measurement from commit `852d8b4`.
- Tool status: all eight routes measured. No route printed **FAILED** or **SKIPPED**.

## Results

| Route | Notional | Quoted out | Price impact | Pool fee | Network fee | Net gap | Net edge (bps) | Clears 30 bps | Block | Source URL | Read time (UTC) | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Base `cbBTC>cbZEC` | $50.00 | 0.07449503 cbZEC ($49.37) | 1.2414 bps | $0.5247 (0.05% + 1.00%, inside router quote) | $0.001615 (gas 0.006 gwei = $0.001609; L1 $0.000006) | -$0.7805 | -156.1 bps | No (-156.1 < 30) | 71670278 | https://basescan.org/block/71670278 | 2026-12-17T16:20:31.440Z | REFUSE |
| Base `cbBTC>WETH` | $50.00 | 0.034018243428766630 WETH ($49.88) | 0.0174 bps | $0.0250 (0.05%, inside router quote) | $0.000765 (gas 0.006 gwei = $0.000759; L1 $0.000006) | -$0.2750 | -55.0 bps | No (-55.0 < 30) | 71670280 | https://basescan.org/block/71670280 | 2026-12-17T16:20:32.350Z | REFUSE |
| Base `WETH>cbBTC` | $50.00 | 0.00109856 cbBTC ($50.07) | 0.0157 bps | $0.0250 (0.05%, inside router quote) | $0.000828 (gas 0.006 gwei = $0.000823; L1 $0.000006) | -$0.0784 | -15.7 bps | No (-15.7 < 30) | 71670285 | https://basescan.org/block/71670285 | 2026-12-17T16:20:32.547Z | REFUSE |
| Base `WETH>USDC` | $50.00 | 49.850052 USDC ($49.85) | 0.0012 bps | $0.1500 (0.30%, inside router quote) | $0.000647 (gas 0.006 gwei = $0.000642; L1 $0.000006) | -$0.3058 | -61.2 bps | No (-61.2 < 30) | 71670286 | https://basescan.org/block/71670286 | 2026-12-17T16:20:32.853Z | REFUSE |
| Base `cbBTC>USDC` | $50.00 | 49.877702 USDC ($49.87) | 0.0185 bps | $0.0250 (0.05%, inside router quote) | $0.000711 (gas 0.006 gwei = $0.000705; L1 $0.000006) | -$0.2783 | -55.7 bps | No (-55.7 < 30) | 71670287 | https://basescan.org/block/71670287 | 2026-12-17T16:20:33.057Z | REFUSE |
| Arbitrum `WETH>USDC` | $50.00 | 49.938080 USDC ($49.99) | 0.0181 bps | $0.0250 (0.05%, inside router quote) | $0.004132 (gas 0.02 gwei = $0.004070; L1 $0.000062) | -$0.1722 | -34.4 bps | No (-34.4 < 30) | 534204934 | https://arbiscan.io/block/534204934 | 2026-12-17T16:20:33.308Z | REFUSE |
| Arbitrum `WETH>WBTC` | $50.00 | 0.00109625 WBTC ($49.96) | 0.0632 bps | $0.0250 (0.05%, inside router quote) | $0.004116 (gas 0.02 gwei = $0.004053; L1 $0.000062) | -$0.1964 | -39.3 bps | No (-39.3 < 30) | 534204934 | https://arbiscan.io/block/534204934 | 2026-12-17T16:20:33.494Z | REFUSE |
| Arbitrum `ARB>WETH` | $50.00 | 0.034102866912258410 WETH ($50.04) | 0.0893 bps | $0.0250 (0.05%, inside router quote) | $0.004054 (gas 0.020034 gwei = $0.003992; L1 $0.000062) | -$0.1143 | -22.9 bps | No (-22.9 < 30) | 534204936 | https://arbiscan.io/block/534204936 | 2026-12-17T16:20:33.691Z | REFUSE |

## Reviewed router, token and pool-fee settings

Each setting below has the source URL and read time UTC. The settings are also recorded in the tool's `CHAINS` and `ROUTES` tables.

### Router and factory

| Chain | Setting | Address | Source URL | Read time (UTC) |
| --- | --- | --- | --- | --- |
| Base | QuoterV2 | `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` | https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments | 2026-12-17T16:07:33Z |
| Base | Uniswap V3 Factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments | 2026-12-17T16:07:33Z |
| Arbitrum | QuoterV2 | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` | https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments | 2026-12-17T16:07:34Z |
| Arbitrum | Uniswap V3 Factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments | 2026-12-17T16:07:34Z |
| Base | GasPriceOracle predeploy (`getL1Fee`) | `0x420000000000000000000000000000000000000F` | https://docs.base.org/base-chain/specs/protocol/execution/evm/predeploys | 2026-12-17T16:09:03Z |
| Arbitrum | NodeInterface (`gasEstimateComponents`) | `0x00000000000000000000000000000000000000C8` | https://docs.arbitrum.io/arbitrum-essentials/nodeinterface/reference | 2026-12-17T16:07:34Z |

### Tokens

| Chain | Token | Address | Decimals | Source URL | Read time (UTC) |
| --- | --- | --- | --- | --- | --- |
| Base | WETH | `0x4200000000000000000000000000000000000006` | 18 | https://docs.base.org/base-chain/specs/protocol/execution/evm/predeploys | 2026-12-17T16:09:03Z |
| Base | USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | 6 | https://developers.circle.com/stablecoins/usdc-contract-addresses | 2026-12-17T16:07:33Z |
| Base | cbBTC | `0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf` | 8 | https://www.coinbase.com/blog/coinbase-wrapped-btc-cbbtc-is-now-live | 2026-12-17T16:09:03Z |
| Base | cbZEC | `0xB2000000000000000000008501b13360000cb2EC` | 8 | https://basescan.org/token/0xB2000000000000000000008501b13360000cb2EC | 2026-12-17T16:09:03Z |
| Arbitrum | WETH | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | 18 | https://docs.arbitrum.io/chain-info | 2026-12-17T16:08:40Z |
| Arbitrum | USDC | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | 6 | https://docs.arbitrum.io/arbitrum-bridge/usdc-arbitrum-one | 2026-12-17T16:07:33Z |
| Arbitrum | WBTC | `0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f` | 8 | https://api.dexscreener.com/latest/dex/tokens/0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f | 2026-12-17T16:04:08Z |
| Arbitrum | ARB | `0x912CE59144191C1204E64559FE8253a0e49E6548` | 18 | https://docs.arbitrum.foundation/deployment-addresses | 2026-12-17T16:09:03Z |

Symbols and decimals were also read on chain at Base block 71665050 (2026-12-17T16:03:05Z) and Arbitrum block 534201067 (2026-12-17T16:03:10Z).

### Pool fee tiers

Each chosen tier was the deepest Uniswap V3 pool for the pair in Dexscreener at the liquidity read time, then confirmed with factory `getPool(tokenA, tokenB, fee)` and the pool `fee()` call at Base block 71666729 / Arbitrum block 534202284 (read 2026-12-17T16:08:43Z).

| Chain | Hop | Fee tier | Pool address | Pool source URL / read time | Liquidity source URL / read time |
| --- | --- | --- | --- | --- | --- |
| Base | cbBTC>USDC (legacy hop 1) | 500 (0.05%) | `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef` | https://basescan.org/address/0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef at 2026-12-17T16:08:43Z | https://dexscreener.com/base/0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef at 2026-12-17T16:03:41Z |
| Base | USDC>cbZEC (legacy hop 2) | 10000 (1.00%) | `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a` | https://basescan.org/address/0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a at 2026-12-17T16:08:43Z | https://dexscreener.com/base/0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a at 2026-12-17T16:03:41Z |
| Base | cbBTC>WETH and WETH>cbBTC | 500 (0.05%) | `0x7aea2e8a3843516afa07293a10ac8e49906dabd1` | https://basescan.org/address/0x7aea2e8a3843516afa07293a10ac8e49906dabd1 at 2026-12-17T16:08:43Z | https://dexscreener.com/base/0x7aea2e8a3843516afa07293a10ac8e49906dabd1 at 2026-12-17T16:03:41Z |
| Base | WETH>USDC | 3000 (0.30%) | `0x6c561b446416e1a00e8e93e221854d6ea4171372` | https://basescan.org/address/0x6c561b446416e1a00e8e93e221854d6ea4171372 at 2026-12-17T16:08:43Z | https://dexscreener.com/base/0x6c561b446416e1a00e8e93e221854d6ea4171372 at 2026-12-17T16:03:41Z |
| Base | cbBTC>USDC | 500 (0.05%) | `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef` | https://basescan.org/address/0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef at 2026-12-17T16:08:43Z | https://dexscreener.com/base/0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef at 2026-12-17T16:03:41Z |
| Arbitrum | WETH>USDC | 500 (0.05%) | `0xc6962004f452be9203591991d15f6b388e09e8d0` | https://arbiscan.io/address/0xc6962004f452be9203591991d15f6b388e09e8d0 at 2026-12-17T16:08:43Z | https://dexscreener.com/arbitrum/0xc6962004f452be9203591991d15f6b388e09e8d0 at 2026-12-17T16:04:08Z |
| Arbitrum | WETH>WBTC | 500 (0.05%) | `0x2f5e87c9312fa29aed5c179e456625d79015299c` | https://arbiscan.io/address/0x2f5e87c9312fa29aed5c179e456625d79015299c at 2026-12-17T16:08:43Z | https://dexscreener.com/arbitrum/0x2f5e87c9312fa29aed5c179e456625d79015299c at 2026-12-17T16:04:08Z |
| Arbitrum | ARB>WETH | 500 (0.05%) | `0xc6f780497a95e246eb9449f5e4770916dcd6396a` | https://arbiscan.io/address/0xc6f780497a95e246eb9449f5e4770916dcd6396a at 2026-12-17T16:08:43Z | https://dexscreener.com/arbitrum/0xc6f780497a95e246eb9449f5e4770916dcd6396a at 2026-12-17T16:04:08Z |

## Live read sources

- Base RPC: `https://base-rpc.publicnode.com`, then `https://mainnet.base.org` (fallback).
- Arbitrum One RPC: `https://arb1.arbitrum.io/rpc` (official public RPC, https://docs.arbitrum.io/chain-info read 2026-12-17T16:08:40Z).
- Quote calls: Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` on Base and `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` on Arbitrum, `eth_call` at the blocks in the results table.
- Pool spot reads: `slot0()` at the same block as each quote.
- Prices: Dexscreener token endpoints (`https://api.dexscreener.com/latest/dex/tokens/<token address>`), read at each route's read time.
- Base block explorer: `https://basescan.org/block/<block>`. Arbitrum block explorer: `https://arbiscan.io/block/<block>`.

## Boundary

This measurement used the real preflight tool at commit `822afa0e30647e30881a5af468ff4059de82aaa1` only. It read one block per route and public price sources. It did not sign, send, or move money. Every number comes from a live call at the named block and read time. No failed or skipped route was filled with zero.

Limits of this run: **n=1 per route**, one block per route (not one shared block across all routes), and no persistence pass over a longer window. The base route's L1 estimate uses placeholder calldata (160 bytes of `0x01`) as the existing tool does. A route that cleared the floor would still need a repeat run, at least a second size, and the vote steps before any send.

## Follow-up run: two closest routes, size sweep and 5-minute $50 repeat (16:34–16:39 UTC)

This run tested the two routes closest to the floor in the 16:20 table: Base `WETH>cbBTC` and Arbitrum `ARB>WETH`. It read each route at $10.00, $50.00 and $200.00 on the **same block per route** with the same price read, then read both routes at $50.00 every 30 seconds for 5 minutes (11 readings per route, at 0, 30, ..., 300 seconds). The earlier 16:20 table above is kept unchanged.

- Tool: `relay-worker/scripts/quoter-preflight.mjs` with optional pinned `blockNumber` and `prices` inputs added for same-block sizing (defaults unchanged; based on `822afa0e30647e30881a5af468ff4059de82aaa1`).
- Rule set from `relay-worker/contract.json`: `MIN_EDGE_BPS` 30, `MAX_TRADE_USD` $50, `SLIPPAGE_BPS` 30, `MAX_GAS_GWEI` 0.05.
- Size sweep: started 2026-12-17T16:34:37.234Z. Base sizes shared block 71674510 and prices read at 16:34:37.406Z / 16:34:37.435Z; Arbitrum sizes shared block 534208056 and prices read at 16:34:38.383Z / 16:34:38.464Z.
- Repeat: first read 2026-12-17T16:34:39.133Z (Base) / 16:34:39.299Z (Arbitrum); last read 2026-12-17T16:39:39.348Z (Base) / 16:39:39.585Z (Arbitrum). Run ended 16:39:39.585Z.
- Scope: read-only. No keys, no signatures, no sends, no money moved.
- Tool status: 28 live readings (6 size + 22 repeat). No reading printed **FAILED** or **SKIPPED**. A failed read is printed **FAILED** and excluded, never set to zero.
- Rule note: $200.00 is above `MAX_TRADE_USD` $50.00, so the tool adds a cap refusal reason at $200.00. The net edge in bps is still reported as measured; a $200.00 trade cannot pass the rule set without a rule change.
- Floor result: **No reading cleared 30 bps.** All readings were REFUSE. The closest reading was Arbitrum `ARB>WETH` at $50.00, **-18.96 bps**, read at 2026-12-17T16:37:39.471Z at block 534208728 (https://arbiscan.io/block/534208728). One reading alone would not justify a vote even if it cleared the floor; here none cleared.

### Summary per route and size

For $50.00, `n=12` combines the one same-block size-sweep reading and the 11 repeat readings. The repeat-only row shows the 11 timed readings. Min, max and median are net edge in bps after the rule-set costs (gas, L1, 30 bps slippage, revert reserve). `Cleared 30 bps` counts readings with net edge at or above 30 bps; failed reads would be excluded.

| Route | Size | Sample | n | Min (bps) | Max (bps) | Median (bps) | Cleared 30 bps | Block range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Base `WETH>cbBTC` | $10.00 | size sweep | 1 | -30.96 | -30.96 | -30.96 | 0 | 71674510–71674510 |
| Base `WETH>cbBTC` | $50.00 | all $50 readings (size sweep + repeat) | 12 | -46.64 | -27.30 | -29.71 | 0 | 71674510–71676019 |
| Base `WETH>cbBTC` | $50.00 | repeat only | 11 | -46.64 | -27.30 | -29.79 | 0 | 71674518–71676019 |
| Base `WETH>cbBTC` | $200.00 | size sweep (above $50 cap) | 1 | -29.31 | -29.31 | -29.31 | 0 | 71674510–71674510 |
| Arbitrum `ARB>WETH` | $10.00 | size sweep | 1 | -41.27 | -41.27 | -41.27 | 0 | 534208056–534208056 |
| Arbitrum `ARB>WETH` | $50.00 | all $50 readings (size sweep + repeat) | 12 | -39.97 | -18.96 | -32.98 | 0 | 534208056–534209168 |
| Arbitrum `ARB>WETH` | $50.00 | repeat only | 11 | -39.97 | -18.96 | -32.59 | 0 | 534208056–534209168 |
| Arbitrum `ARB>WETH` | $200.00 | size sweep (above $50 cap) | 1 | -33.96 | -33.96 | -33.96 | 0 | 534208056–534208056 |

### Same-block size sweep (one block per route)

All three sizes for a route used the same block and the same first price read. Read time is each reading's completion time UTC; source URL is the block explorer for that route's block.

| Route | Size | Net edge (bps) | Cleared 30 bps | Price impact (bps) | Block | Source URL | Read time (UTC) | Result and reasons |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Base `WETH>cbBTC` | $10.00 | -30.96 | No | 0.0902 | 71674510 | https://basescan.org/block/71674510 | 2026-12-17T16:34:37.885Z | REFUSE: net edge -31.0 bps is below MIN_EDGE_BPS 30 |
| Base `WETH>cbBTC` | $50.00 | -29.63 | No | 0.0902 | 71674510 | https://basescan.org/block/71674510 | 2026-12-17T16:34:38.109Z | REFUSE: net edge -29.6 bps is below MIN_EDGE_BPS 30 |
| Base `WETH>cbBTC` | $200.00 | -29.31 | No | 0.0218 | 71674510 | https://basescan.org/block/71674510 | 2026-12-17T16:34:38.315Z | REFUSE: size $200.00 is above MAX_TRADE_USD $50.00; net edge -29.3 bps is below MIN_EDGE_BPS 30 |
| Arbitrum `ARB>WETH` | $10.00 | -41.27 | No | 0.0178 | 534208056 | https://arbiscan.io/block/534208056 | 2026-12-17T16:34:38.580Z | REFUSE: net edge -41.3 bps is below MIN_EDGE_BPS 30 |
| Arbitrum `ARB>WETH` | $50.00 | -34.90 | No | 0.0892 | 534208056 | https://arbiscan.io/block/534208056 | 2026-12-17T16:34:38.740Z | REFUSE: net edge -34.9 bps is below MIN_EDGE_BPS 30 |
| Arbitrum `ARB>WETH` | $200.00 | -33.96 | No | 0.3568 | 534208056 | https://arbiscan.io/block/534208056 | 2026-12-17T16:34:38.938Z | REFUSE: size $200.00 is above MAX_TRADE_USD $50.00; net edge -34.0 bps is below MIN_EDGE_BPS 30 |

### Five-minute $50 repeat — Base `WETH>cbBTC`

Window: 2026-12-17T16:34:39.133Z to 2026-12-17T16:39:39.348Z UTC. Blocks: 71674518 to 71676019. No FAILED or SKIPPED readings. Summary: n=11, min -46.64 bps, max -27.30 bps, median -29.79 bps, cleared 30 bps: 0.

| Reading | Size | Net edge (bps) | Cleared 30 bps | Block | Source URL | Read time (UTC) | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | $50.00 | -29.63 | No | 71674518 | https://basescan.org/block/71674518 | 2026-12-17T16:34:39.133Z | REFUSE |
| 2 | $50.00 | -27.30 | No | 71674669 | https://basescan.org/block/71674669 | 2026-12-17T16:35:09.255Z | REFUSE |
| 3 | $50.00 | -31.81 | No | 71674819 | https://basescan.org/block/71674819 | 2026-12-17T16:35:39.342Z | REFUSE |
| 4 | $50.00 | -29.79 | No | 71674969 | https://basescan.org/block/71674969 | 2026-12-17T16:36:09.241Z | REFUSE |
| 5 | $50.00 | -28.54 | No | 71675120 | https://basescan.org/block/71675120 | 2026-12-17T16:36:39.604Z | REFUSE |
| 6 | $50.00 | -27.30 | No | 71675269 | https://basescan.org/block/71675269 | 2026-12-17T16:37:09.324Z | REFUSE |
| 7 | $50.00 | -27.39 | No | 71675419 | https://basescan.org/block/71675419 | 2026-12-17T16:37:39.229Z | REFUSE |
| 8 | $50.00 | -46.64 | No | 71675569 | https://basescan.org/block/71675569 | 2026-12-17T16:38:09.284Z | REFUSE |
| 9 | $50.00 | -44.03 | No | 71675719 | https://basescan.org/block/71675719 | 2026-12-17T16:38:39.274Z | REFUSE |
| 10 | $50.00 | -44.03 | No | 71675870 | https://basescan.org/block/71675870 | 2026-12-17T16:39:09.422Z | REFUSE |
| 11 | $50.00 | -44.12 | No | 71676019 | https://basescan.org/block/71676019 | 2026-12-17T16:39:39.348Z | REFUSE |

### Five-minute $50 repeat — Arbitrum `ARB>WETH`

Window: 2026-12-17T16:34:39.299Z to 2026-12-17T16:39:39.585Z UTC. Blocks: 534208056 to 534209168. No FAILED or SKIPPED readings. Summary: n=11, min -39.97 bps, max -18.96 bps, median -32.59 bps, cleared 30 bps: 0.

| Reading | Size | Net edge (bps) | Cleared 30 bps | Block | Source URL | Read time (UTC) | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | $50.00 | -34.90 | No | 534208056 | https://arbiscan.io/block/534208056 | 2026-12-17T16:34:39.299Z | REFUSE |
| 2 | $50.00 | -36.40 | No | 534208172 | https://arbiscan.io/block/534208172 | 2026-12-17T16:35:09.561Z | REFUSE |
| 3 | $50.00 | -27.26 | No | 534208285 | https://arbiscan.io/block/534208285 | 2026-12-17T16:35:39.558Z | REFUSE |
| 4 | $50.00 | -24.63 | No | 534208402 | https://arbiscan.io/block/534208402 | 2026-12-17T16:36:09.478Z | REFUSE |
| 5 | $50.00 | -35.83 | No | 534208514 | https://arbiscan.io/block/534208514 | 2026-12-17T16:36:39.835Z | REFUSE |
| 6 | $50.00 | -32.59 | No | 534208621 | https://arbiscan.io/block/534208621 | 2026-12-17T16:37:09.557Z | REFUSE |
| 7 | $50.00 | -18.96 | No | 534208728 | https://arbiscan.io/block/534208728 | 2026-12-17T16:37:39.471Z | REFUSE |
| 8 | $50.00 | -25.85 | No | 534208839 | https://arbiscan.io/block/534208839 | 2026-12-17T16:38:09.517Z | REFUSE |
| 9 | $50.00 | -33.37 | No | 534208948 | https://arbiscan.io/block/534208948 | 2026-12-17T16:38:39.498Z | REFUSE |
| 10 | $50.00 | -39.97 | No | 534209055 | https://arbiscan.io/block/534209055 | 2026-12-17T16:39:09.677Z | REFUSE |
| 11 | $50.00 | -31.93 | No | 534209168 | https://arbiscan.io/block/534209168 | 2026-12-17T16:39:39.585Z | REFUSE |

### What this run found

- Size: on the same block, Base `WETH>cbBTC` moved from -30.96 bps at $10.00 to -29.63 bps at $50.00 and -29.31 bps at $200.00; Arbitrum `ARB>WETH` moved from -41.27 bps to -34.90 bps and -33.96 bps. The small gain with size comes mostly from fixed gas and revert costs spread over a larger notional. Price impact was under 0.36 bps at every size. Neither route came close to +30 bps.
- Time: at $50.00, Base `WETH>cbBTC` stayed negative and got worse in the last four readings (about -44 bps, from 16:38:09Z to 16:39:39Z). Arbitrum `ARB>WETH` moved between -39.97 bps and -18.96 bps, with its best reading at 16:37:39.471Z. Both routes returned REFUSE in every reading; no repeated reading cleared the floor.
- Verdict: **neither route is good under the measured-edge rule.** Size and time do not close the gap to +30 bps.

### Need from Chenzo

Nothing is needed for this read-only run. If you want to pursue these routes further, $200.00 is above `MAX_TRADE_USD` $50.00, so any size above $50.00 needs a rule change and vote first. Otherwise these two routes should stay off the send list.

## Mainnet Aave V3 hot accounts — expected liquidation bonus and net at block 26651497 (17:16 UTC)

This section keeps the earlier 16:20 and 16:34–16:39 tables unchanged. It is a read-only Aave V3 Ethereum mainnet check at chain 1. There was no `jobs/watch-mainnet/last.json` in the workspace, so the run used the fixed watch set `repo/data/liquidation-scout/watchlist.json` (95 accounts, built at block 26645822, read 2026-12-16T22:17:41.288Z, rule debt at least $100,000 and health factor under 1.10) and made a fresh mainnet read at the latest block through `https://ethereum-rpc.publicnode.com`. All 95 accounts answered at the pinned block; the top 5 by lowest health factor are below. No input printed **FAILED**. A failed input would have been printed **FAILED** with its reason and excluded, never set to zero.

**Key result:** all 5 accounts have health factor above 1.00 at this block (1.00068469 to 1.00074666), so **none is liquidatable at current state**. The expected bonus and net below are the conditional amounts if health factor falls below 1.00 with the same debt, collateral, bonus and fee inputs. A direct `liquidationCall` at current state would revert and lose gas. These are estimates only; no vote is proposed from them.

- Block: **26651497** (chain id 1), block timestamp 2026-12-17T17:16:35Z.
- Account reads: Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, `getUserAccountData(address)` for all 95 watch accounts at block 26651497, via `https://ethereum-rpc.publicnode.com`. Read time: **2026-12-17T17:16:43.162Z**. Source URL: https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2.
- Positions, reserve config and e-mode: AaveProtocolDataProvider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, `getUserReserveData`, `getReserveConfigurationData`, plus Pool `getUserEMode`, `getEModeCategoryCollateralConfig`, `getConfiguration` at block 26651497. Per-account detail read times are in the source table below (2026-12-17T17:16:47.115Z to 2026-12-17T17:16:52.511Z). Source URLs: https://etherscan.io/address/0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD and https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2.
- Closing collateral asset: all 5 accounts hold one collateral asset and owe WETH only. The closing collateral asset is that collateral asset (`weETH` for ranks 1, 2, 4 and 5; `wstETH` for rank 3).
- **Applicable liquidation bonus:** all 5 accounts are in e-mode category 1 (`ETH correlated`): LTV 9300 bps, liquidation threshold 9500 bps, liquidation bonus **10100 bps (a 1.00% bonus, 100 bps over the debt repaid)**. Source: Pool `getEModeCategoryCollateralConfig(1)` at block 26651497 via `https://ethereum-rpc.publicnode.com`, read 2026-12-17T17:16:47.115Z to 2026-12-17T17:16:52.511Z; Pool URL https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2; Aave V3 Pool docs https://aave.com/docs/aave-v3/smart-contracts/pool (read 2026-12-17T17:12Z); Aave address book https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol (read 2026-12-17T17:12Z). The base reserve config bonus is 10700 bps for weETH (7.00%) and 10600 bps for wstETH (6.00%), but Aave V3 liquidation logic uses the e-mode category bonus for collateral in the user's e-mode category (source: https://github.com/aave-dao/aave-v3-origin/blob/main/src/contracts/protocol/libraries/logic/LiquidationLogic.sol, read 2026-12-17T17:13Z). The account reads confirm e-mode applies: each `getUserAccountData` liquidation threshold is 9500 bps, matching e-mode category 1 and not the base reserve thresholds of 8100 bps (weETH) or 8200 bps (wstETH).
- Close factor: **5000 bps (50%)** because health factor is above 0.95 and both collateral and debt are at least $2,000. Source: Aave V3 Pool docs https://aave.com/docs/aave-v3/smart-contracts/pool (read 2026-12-17T17:12Z). Debt to cover = 50% of total debt. Expected gross bonus = debt to cover × 100/10000.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, `getAssetPrice(asset)` at block 26651497 via `https://ethereum-rpc.publicnode.com`, read 2026-12-17T17:16:43.659Z (WETH and ETH/USD) and 2026-12-17T17:16:47Z to 2026-12-17T17:16:52Z (weETH, wstETH). Values: WETH/ETH = $1,500.61010352, weETH = $1,666.81660341, wstETH = $1,878.9248988. Source URL: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Gas price: `eth_gasPrice` = 731,583,316 wei = **0.731583316 gwei**, read 2026-12-17T17:16:43.570Z via `https://ethereum-rpc.publicnode.com`. Block 26651497 base fee was 731,556,145 wei.
- Gas units: **1,169,527 gas**, the median gas used of **n=8 single-`LiquidationCall` transactions** in blocks 26641497–26651497 (min 390,919; max 4,839,456; all 15 transactions in that window, including multi-liquidation transactions, had median 1,723,168). Source: `eth_getLogs` for Aave V3 Pool `LiquidationCall` topic `0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286` over blocks 26641497–26651497, then `eth_getTransactionReceipt` `gasUsed`, via `https://ethereum-rpc.publicnode.com`. Logs read 2026-12-17T17:16:43.659Z; receipts read 2026-12-17T17:16:46.218Z. 29 logs from 15 transactions, 0 receipt failures. Gas cost = 1,169,527 × 0.731583316 gwei × $1,500.61010352 = **$1.28393167 per liquidation**, shown as $1.28 below.
- Fees subtracted from gross bonus:
  - **Liquidation protocol fee** from Pool `getConfiguration(collateral)` bits 152–167 at block 26651497: weETH **1000 bps (10% of the bonus)**, wstETH **2000 bps (20% of the bonus)**. Source: Pool `getConfiguration` via `https://ethereum-rpc.publicnode.com` (read 2026-12-17T17:16:47Z to 2026-12-17T17:16:52Z) and Aave V3 Pool docs field table https://aave.com/docs/aave-v3/smart-contracts/pool (read 2026-12-17T17:12Z). Protocol fee = gross bonus × protocol fee bps / 10000.
  - **Swap fee** from the deepest Uniswap V3 collateral/WETH pool by collateral balance at block 26651497: weETH/WETH 0.05% pool `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` (fee 500 = **5 bps**, balance 1,088.49 weETH = $1,814,320.04); wstETH/WETH 0.01% pool `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` (fee 100 = **1 bp**, balance 652.06 wstETH = $1,224,133.38). Source: Uniswap V3 Factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` `getPool` and token `balanceOf` via `https://ethereum-rpc.publicnode.com`, read 2026-12-17T17:16:47.806Z to 2026-12-17T17:16:53.160Z. Swap fee = (debt to cover + gross bonus − protocol fee) × pool fee bps / 10000. **Price impact and market slippage are not included in this net; the net is before those costs.**
  - **Flash loan fee**: **0 bps** on Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (protocol fees collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, `getFlashLoanFeePercentage` = 0), the funding route the project contract uses. Source read via `https://ethereum-rpc.publicnode.com` at block 26651497, 2026-12-17T17:16:46.551Z. Aave V3 Pool `FLASHLOAN_PREMIUM_TOTAL` = 5 bps at the same block; the last column shows the net if the Aave flash loan were used instead.

### Top 5 accounts by lowest health factor (watchlist read at block 26651497)

| # | Address | Health factor | Total debt (USD) | Closing collateral asset | Liquidation bonus (bps) | Expected gross bonus (USD) | Expected gas cost (USD) | Expected net after gas and fees (USD) | Liquidatable at current state | Block | Bonus source URL and read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.00068469 | 3,333,976.43 | weETH | 10100 (100 bps bonus; base 10700) | 16,669.88 | 1.28 | 14,160.61 | No (HF > 1.00) | 26651497 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 (Pool `getEModeCategoryCollateralConfig(1)` at block 26651497, 2026-12-17T17:16:47.115Z) |
| 2 | `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.00068638 | 1,689,294.88 | weETH | 10100 (100 bps bonus; base 10700) | 8,446.47 | 1.28 | 7,174.42 | No (HF > 1.00) | 26651497 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 (Pool `getEModeCategoryCollateralConfig(1)` at block 26651497, 2026-12-17T17:16:48.352Z) |
| 3 | `0xe2d6048b90c127f6e9eeacba729bcedfac497a88` | 1.00071267 | 1,254,483.33 | wstETH | 10100 (100 bps bonus; base 10600) | 6,272.42 | 1.28 | 4,953.42 | No (HF > 1.00) | 26651497 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 (Pool `getEModeCategoryCollateralConfig(1)` at block 26651497, 2026-12-17T17:16:49.580Z) |
| 4 | `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | 1.00072559 | 1,502,057.07 | weETH | 10100 (100 bps bonus; base 10700) | 7,510.29 | 1.28 | 6,379.08 | No (HF > 1.00) | 26651497 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 (Pool `getEModeCategoryCollateralConfig(1)` at block 26651497, 2026-12-17T17:16:51.240Z) |
| 5 | `0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191` | 1.00074666 | 1,710,655.00 | weETH | 10100 (100 bps bonus; base 10700) | 8,553.27 | 1.28 | 7,265.15 | No (HF > 1.00) | 26651497 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 (Pool `getEModeCategoryCollateralConfig(1)` at block 26651497, 2026-12-17T17:16:52.511Z) |

### Arithmetic and fee detail

`debt to cover = total debt × 50%`; `gross bonus = debt to cover × 100/10000`; `protocol fee = gross bonus × protocol fee bps/10000`; `swap fee = (debt to cover + gross bonus − protocol fee) × pool fee bps/10000`; `gas = 1,169,527 × 0.731583316 gwei × $1,500.61010352`; `net = gross bonus − protocol fee − swap fee − flash fee − gas`. The flash fee is 0 with Balancer V2 (project contract route). The last column shows the net with the Aave V3 Pool flash premium of 5 bps.

| # | Debt to cover (USD) | Gross bonus (USD) | Protocol fee bps | Protocol fee (USD) | Swap fee bps | Swap fee (USD) | Flash fee (USD) | Gas cost (USD) | Expected net (USD) | Net with Aave flash 5 bps (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1,666,988.22 | 16,669.88 | 1000 | 1,666.99 | 5 | 841.00 | 0.00 | 1.28 | 14,160.61 | 13,327.12 |
| 2 | 844,647.44 | 8,446.47 | 1000 | 844.65 | 5 | 426.12 | 0.00 | 1.28 | 7,174.42 | 6,752.09 |
| 3 | 627,241.66 | 6,272.42 | 2000 | 1,254.48 | 1 | 63.23 | 0.00 | 1.28 | 4,953.42 | 4,639.80 |
| 4 | 751,028.54 | 7,510.29 | 1000 | 751.03 | 5 | 378.89 | 0.00 | 1.28 | 6,379.08 | 6,003.56 |
| 5 | 855,327.50 | 8,553.27 | 1000 | 855.33 | 5 | 431.51 | 0.00 | 1.28 | 7,265.15 | 6,837.49 |

### Per-account position reads at block 26651497

All five accounts have only two non-zero reserves: WETH variable debt and one collateral-enabled asset (weETH or wstETH). All reserve position reads succeeded (0 FAILED). Source: AaveProtocolDataProvider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` `getUserReserveData` via `https://ethereum-rpc.publicnode.com` at block 26651497; detail read times are the same as the per-account rows above.

| # | Collateral asset (address) | Collateral balance | Collateral USD | Debt asset (address) | Debt balance | Debt USD | eMode |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | weETH `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee` | 2,106.921518807112648010 | 3,511,851.77 | WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 2,221.747291981073352314 | 3,333,976.43 | 1 |
| 2 | weETH `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee` | 1,067.559351824359606632 | 1,779,425.65 | WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 1,125.738706306597259917 | 1,689,294.88 | 1 |
| 3 | wstETH `0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0` | 703.301046726501205376 | 1,321,449.85 | WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 835.982193605297810299 | 1,254,483.33 | 1 |
| 4 | weETH `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee` | 949.270568840112004344 | 1,582,259.95 | WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 1,000.964253041809298257 | 1,502,057.07 | 1 |
| 5 | weETH `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee` | 1,081.123126632459149817 | 1,802,033.98 | WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 1,139.972998571780643627 | 1,710,655.00 | 1 |

### What this run found

- The 5 hottest watched mainnet accounts are all just above the liquidation line: health factors are 1.00068469 to 1.00074666. None can be liquidated at block 26651497. The conditional net after gas and fees is $4,953.42 to $14,160.61 per account (using the Balancer V2 flash loan at 0 bps), before price impact.
- All 5 are in e-mode category 1, so the applicable liquidation bonus is **1.00% (100 bps)**, not the 6–7% base reserve bonus. The 1000 bps weETH or 2000 bps wstETH liquidation protocol fee then takes 10% or 20% of that bonus, and the swap pool fee takes its share. On rank 3 (wstETH), the 20% protocol fee is the largest single cost after the bonus.
- Gas is very cheap at this block (0.7316 gwei, $1.28 per liquidation at 1,169,527 gas). It does not change the result. The main risks not priced in this table are swap price impact at $0.6M–$1.7M size, the health factor crossing below 1.00, and the speed needed to win the liquidation.
- No input failed. No vote is proposed from these estimates.

### Need from Chenzo

Nothing is needed for this read-only run. If you want to pursue mainnet liquidations of these accounts, tell me whether to run a repeat watch on them and whether to measure swap price impact; any mainnet send would need its own rule and vote first.
