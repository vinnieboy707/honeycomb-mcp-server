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

## Mainnet Aave V3 hot accounts — swap price impact at block 26651497 (18:06 UTC)

This section keeps the earlier 16:20, 16:34–16:39 and 17:16 tables unchanged. It measures the swap price impact for the same top 5 accounts at the same block **26651497** (chain 1), with fresh reads from **2026-12-17T18:06:25Z to 2026-12-17T18:06:29Z UTC**. Scope: read-only. No keys, no signatures, no sends, no money moved.

**Key result:** all 5 quotes succeeded. **0 FAILED, 0 excluded.** Price impact through the liquidator's actual allowlisted pool is **0.7962 to 20.4335 bps**. The existing-formula net after price impact is **$4,903.08 to $11,396.51** per account. The actual quoted WETH output gives **$4,403.39 to $9,820.00** after debt and gas; the difference is the same-block pool spot versus Aave oracle basis, shown below. All 5 accounts still have health factor above 1.00 at block 26651497, so **none is liquidatable now**. These are conditional estimates only. **No vote is proposed from these estimates.**

### Venue the liquidator actually uses at block 26651497

Aave V3's `SwapCollateralAdapter` is **not** used. The project's mainnet `FlashLiquidator` `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` uses the **Balancer V2 Vault** as flash lender and **Uniswap V3 SwapRouter02** for the swap, through an owner-allowlisted direct pool.

- `FlashLiquidator` reads at block 26651497: `router()` = `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (Uniswap V3 SwapRouter02); `vault()` = `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (Balancer V2 Vault); `pool()` = `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` (Aave V3 Pool); `paused()` = false; `minProfitBps()` = 10; runtime code 7,678 bytes. `SwapRouter02.WETH9()` = `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` (WETH). Source: https://etherscan.io/address/0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, read via `https://eth.drpc.org` at block 26651497, 2026-12-17T18:06:25.806Z to 18:06:26.397Z.
- The contract source in the sibling aave-keeper-base repo (`contracts/FlashLiquidator.sol`, `receiveFlashLoan` and `_swapCollateral`) confirms the flow: Balancer V2 flash loan of the debt asset, Aave `liquidationCall`, then `SwapRouter02.exactInput` with the owner-allowlisted packed path and `amountIn` equal to the seized collateral delta.
- **Balancer V2 flash fee:** collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, `getFlashLoanFeePercentage()` = **0** at block 26651497 = **0 bps**. Source: https://etherscan.io/address/0xce88686553686DA562CE7Cea497CE749DA109f9F, read 2026-12-17T18:06:26.397Z. Aave V3 Pool `FLASHLOAN_PREMIUM_TOTAL()` = 5 bps at the same block; the liquidator does not use that lender.
- **Owner-allowlisted path:** `allowedPath(keccak256(path))` at block 26651497 is **true** for `weETH→WETH` fee 100 (`0.01%`, **1 bp**) and `wstETH→WETH` fee 100 (**1 bp**). For both pairs, fees 500 (`0.05%`), 3000 (`0.3%`) and 10000 (`1%`) return **false**. Source: FlashLiquidator `allowedPath` at block 26651497, read 2026-12-17T18:06:25.806Z to 18:06:26.397Z; Factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` `getPool` confirms the addresses below.
- **Correction to the 17:16 table:** that table used the deeper weETH/WETH 0.05% pool (`0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3`, fee 500 = 5 bps) for the expected swap fee. That pool is **not** allowlisted on the mainnet liquidator. The actual allowlisted weETH path is the 0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` (fee 100 = 1 bp). This section uses the actual 1 bp pool fee and measures price impact on that pool. The 0.05% pool cannot be used without an owner `setPathAllowed` transaction (not done here).

| Pool | Fee tier | Fee | Token0 / token1 | `sqrtPriceX96` / tick / liquidity at block 26651497 | Pool balances at block 26651497 | `allowedPath` | Pool source URL | Pool read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| weETH/WETH | 100 (0.01%) | 1 bp | WETH / weETH | `75209675478203170611417105863` / -1042 / `519117980724812657131062` | 1,532.2535365582153 WETH; 466.119902303528 weETH | true | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:06:27.068Z to 18:06:29.807Z |
| wstETH/WETH | 100 (0.01%) | 1 bp | wstETH / WETH | `88619367338751970757541556742` / 2240 / `5454523117450472086082357` | 1,358.015645701706 WETH; 651.5073482532737 wstETH | true | https://etherscan.io/address/0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa | 2026-12-17T18:06:28.427Z |

- Quotes: Uniswap V3 **QuoterV2** `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` at block 26651497, on the same 43-byte packed path used by `SwapRouter02.exactInput`. Source URLs: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e and https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments (read 2026-12-17T18:09:35Z). Quoter address also matches the Uniswap mainnet deployments page. As a second call shape, `quoteExactInputSingle` returned the same WETH output for all 5 accounts at block 26651497 (0 wei difference).

### Sources and shared reads at block 26651497

| Item | Value | Source URL | Read time (UTC) |
| --- | --- | --- | --- |
| Block | **26651497**, chain id 1, hash `0xfe558eeeea2719d4aff6d69703ac8a0ad94a492af50d45df596263bf35b16703`, timestamp 2026-12-17T17:16:35Z, base fee 731,556,145 wei | https://etherscan.io/block/26651497 | 2026-12-17T18:06:25.806Z |
| FlashLiquidator | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, code 7,678 bytes; router, vault, pool, paused false, minProfitBps 10; allowedPath checks | https://etherscan.io/address/0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa | 2026-12-17T18:06:25.806Z to 18:06:26.397Z |
| Balancer V2 Vault / collector | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`; collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`; `getFlashLoanFeePercentage()` = 0 (0 bps) | https://etherscan.io/address/0xce88686553686DA562CE7Cea497CE749DA109f9F | 2026-12-17T18:06:26.397Z |
| Aave V3 Pool / DataProvider / Oracle | Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`; DataProvider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`; Oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`; WETH $1,500.61010352; weETH $1,666.81660341; wstETH $1,878.9248988 | https://etherscan.io/address/0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 ; https://etherscan.io/address/0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD ; https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2 | WETH price 2026-12-17T18:06:26.397Z; per-account reads 18:06:27.068Z to 18:06:29.807Z |
| Aave V3 LiquidationLogic formula | `_calculateAvailableCollateralToLiquidate` (collateral amount, bonus collateral and protocol fee rounding) | https://raw.githubusercontent.com/aave-dao/aave-v3-origin/main/src/contracts/protocol/libraries/logic/LiquidationLogic.sol | 2026-12-17T18:09:25.747Z |
| Gas input carried from the same-block 17:16 section | `eth_gasPrice` 731,583,316 wei = 0.731583316 gwei; gas units 1,169,527 (median of n=8 single-`LiquidationCall` txs in blocks 26641497–26651497); gas cost $1.28393167 using WETH price $1,500.61010352 | https://etherscan.io/block/26651497 | gas price 2026-12-17T17:16:43.570Z; gas units/receipts 2026-12-17T17:16:46.218Z |

### Method and arithmetic

All account, position, reserve, oracle, pool and quote reads were made at the pinned block **26651497** through `https://eth.drpc.org` (chain id 1; publicnode refused this archive block without a personal token). All 5 account reads succeeded; 0 FAILED. The closing collateral asset and debt asset come from the fresh account/reserve reads: weETH/WETH for ranks 1, 2, 4 and 5; wstETH/WETH for rank 3. All accounts are in e-mode category 1 (`bonus = 10100 bps`), health factor above 0.95 and both sides at least $2,000, so close factor = 5000 bps (50%).

`debtToCover = floor(debtBalance × 5000 / 10000)` (WETH); `baseCollateral = floor(debtAssetPrice × debtToCover / collateralAssetPrice)` (both tokens 18 decimals); `totalSeized = floor(baseCollateral × 10100 / 10000)`; `bonusCollateral = totalSeized − floor(totalSeized × 10000 / 10100)`; `protocolFeeCollateral = ceil(bonusCollateral × protocolFeeBps / 10000)`; `swapAmount = totalSeized − protocolFeeCollateral`. Protocol fee bps from Pool `getConfiguration(collateral)` bits 152–167: weETH 1000 bps, wstETH 2000 bps.

`spotOut` = `swapAmount` × same-block pool price from `slot0.sqrtPriceX96` × (1 − poolFee/1,000,000); `priceImpactBps = (spotOut − quotedWethOut) / spotOut × 10000`. This is the same definition as the earlier tables: quoted output against the same-block pool spot **after** pool fee. Pool fee and price impact are therefore separate costs.

Existing net formula: `grossBonus = bonusCollateral × collateralPrice`; `protocolFee = protocolFeeCollateral × collateralPrice`; `swapFee = swapNotional × poolFeeBps / 10000` with the actual allowlisted pool fee **1 bp**; `flashFee = 0`; `gas = $1.28393167`; `netBefore = grossBonus − protocolFee − swapFee − flashFee − gas`; `netAfter = netBefore − swapNotional × priceImpactBps / 10000`. The extra `Quoted-WETH net` column is `quotedWethOut − debtToCover` valued at the WETH oracle price, minus gas. It does not normalise pool spot to the Aave oracle; the gap between the two net columns is the pool-spot versus oracle basis (about 7.9–9.4 bps).

### Quote results per account at block 26651497

| # | Address | Collateral | Swap amount (collateral) | Quoted WETH out (USD) | Pool fee | Price impact | Impact cost (USD) | Net before impact (USD) | Net after impact, existing formula (USD) | Quoted-WETH net after debt and gas (USD) | Block | Pool source URL | Quote read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | weETH | 1,009.103885465637 | 1,117.4185041310309 ($1,676,809.50) | 1 bp (0.01%) | **20.4335 bps** | 3,436.90 | 14,833.41 | **11,396.51** | 9,820.00 | 26651497 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:06:27.136Z |
| 2 | `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | weETH | 511.30356123450787 | 566.7568664024699 ($850,481.08) | 1 bp (0.01%) | **10.3639 bps** | 883.26 | 7,515.32 | **6,632.06** | 5,832.36 | 26651497 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:06:27.777Z |
| 3 | `0xe2d6048b90c127f6e9eeacba729bcedfac497a88` | wstETH | 336.5007280235681 | 420.92635443547886 ($631,646.34) | 1 bp (0.01%) | **0.7962 bps** | 50.34 | 4,953.42 | **4,903.08** | 4,403.39 | 26651497 | https://etherscan.io/address/0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa | 2026-12-17T18:06:28.538Z |
| 4 | `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | weETH | 454.6317759010476 | 503.996651111455 ($756,302.47) | 1 bp (0.01%) | **9.2162 bps** | 698.39 | 6,682.19 | **5,983.80** | 5,272.65 | 26651497 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:06:29.251Z |
| 5 | `0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191` | weETH | 517.7686887868148 | 573.9156468897826 ($861,223.62) | 1 bp (0.01%) | **10.4948 bps** | 905.73 | 7,610.36 | **6,704.63** | 5,894.83 | 26651497 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:06:29.868Z |

### Arithmetic and fee detail at block 26651497

Source for account and reserve detail: Aave Pool, AaveProtocolDataProvider and AaveOracle at block 26651497 (addresses and read times in the sources table). Per-account detail read times: #1 18:06:27.068Z, #2 18:06:27.673Z, #3 18:06:28.427Z, #4 18:06:29.183Z, #5 18:06:29.807Z.

| # | Debt to cover (WETH / USD) | Total seized collateral | Protocol fee bps | Protocol fee collateral | Swap amount (collateral) | Gross bonus (USD) | Protocol fee (USD) | Swap notional (USD) | Pool fee (USD) | Flash fee (USD) | Gas (USD) | Net before impact (USD) | Price impact cost (USD) | Net after impact (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1,110.8736459905367 ($1,666,988.22) | 1,010.1039884244731 weETH | 1000 | 1.0001029588361119 weETH | 1,009.103885465637 weETH | 16,669.88 | 1,666.99 | 1,681,991.11 | 168.20 | 0.00 | 1.28 | 14,833.41 | 3,436.90 | 11,396.51 |
| 2 | 562.8693531532987 ($844,647.44) | 511.81030410986415 weETH | 1000 | 0.5067428753563011 weETH | 511.30356123450787 weETH | 8,446.47 | 844.65 | 852,249.27 | 85.22 | 0.00 | 1.28 | 7,515.32 | 883.26 | 6,632.06 |
| 3 | 417.99109680264894 ($627,241.66) | 337.168388198218 wstETH | 2000 | 0.6676601746499367 wstETH | 336.5007280235681 wstETH | 6,272.42 | 1,254.48 | 632,259.60 | 63.23 | 0.00 | 1.28 | 4,953.42 | 50.34 | 4,903.08 |
| 4 | 500.48212652090467 ($751,028.54) | 455.082352487669 weETH | 1000 | 0.45057658662145456 weETH | 454.6317759010476 weETH | 7,510.29 | 751.03 | 757,787.79 | 75.78 | 0.00 | 1.28 | 6,682.19 | 698.39 | 5,983.80 |
| 5 | 569.9864992858903 ($855,327.50) | 518.2818391225796 weETH | 1000 | 0.5131503357649304 weETH | 517.7686887868148 weETH | 8,553.27 | 855.33 | 863,025.45 | 86.30 | 0.00 | 1.28 | 7,610.36 | 905.73 | 6,704.63 |

### What this run found

- **All 5 quotes succeeded at block 26651497; no FAILED and no excluded rows.** The actual liquidator swap venue is the Uniswap V3 0.01% direct pool via SwapRouter02, funded by a Balancer V2 flash loan at 0 bps. Aave's SwapCollateralAdapter is not used.
- **Price impact:** 0.7962 bps on the wstETH account (336.50 wstETH → 420.926 WETH) and 9.2162 to 20.4335 bps on the four weETH accounts (454.63 to 1,009.10 weETH → 503.997 to 1,117.419 WETH). Impact cost is $50.34 to $3,436.90. The four weETH swaps are larger than the weETH balance held by the 0.01% pool (466.12 weETH), but its active liquidity still gives 9–20 bps impact at this block; this is a one-block result and can move.
- **Net after impact:** using the existing formula with the actual 1 bp pool fee, net after impact is **$11,396.51 (rank 1), $6,632.06 (rank 2), $4,903.08 (rank 3), $5,983.80 (rank 4) and $6,704.63 (rank 5)**. The quoted WETH output alone gives a lower net after debt and gas ($9,820.00, $5,832.36, $4,403.39, $5,272.65, $5,894.83) because the pool spot is about 7.9–9.4 bps below the Aave oracle basis; the existing formula normalises price impact to the pool spot, while the quoted-WETH column uses actual output. Both remain positive at this block, conditional on a liquidation being possible.
- **Venue correction:** the earlier 17:16 table used the 0.05% weETH/WETH pool (5 bps fee), but that pool is not allowlisted on the mainnet liquidator. The actual allowlisted weETH path is the 0.01% pool (1 bp fee). The 17:16 table is kept unchanged; this section uses the allowlisted pool.
- **Not liquidatable now:** all 5 health factors are 1.00068469 to 1.00074666, above 1.00. A direct `liquidationCall` at current state would revert and lose gas. The net figures are conditional estimates, not executed profit.
- **Limits:** n=1 quote per account at one block; no repeat over time, no state change between quote and inclusion, no competition or priority-fee model, and no price impact after crossing more ticks than this quote. The 0.05% deeper weETH pool cannot be used without an owner `setPathAllowed` transaction. No vote is proposed from these estimates.

### Need from Chenzo

Nothing is needed for this read-only run. If you want to pursue these mainnet accounts, tell me whether to allow the deeper weETH/WETH 0.05% pool on the mainnet FlashLiquidator with an owner transaction or keep the current 0.01% path, and whether to run a repeat watch and quote over time. Any mainnet send would need its own rule and vote first.

## Hottest account — swap size test on the 0.01% and 0.05% weETH/WETH pools (18:34 UTC)

This section keeps every earlier table unchanged. It tests the hottest account `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` at three weETH-to-WETH swap sizes — **$50, $200 and $1,000** — on the current allowlisted **0.01%** pool and the deeper **0.05%** pool. Scope: read-only. No keys, no signatures, no sends, no money moved. All reads are at the same pinned block **26651497** (chain 1, hash `0xfe558eeeea2719d4aff6d69703ac8a0ad94a492af50d45df596263bf35b16703`, timestamp 2026-12-17T17:16:35Z) through `https://eth.drpc.org`, from **2026-12-17T18:34:10.120Z to 18:34:11.159Z UTC**. Fresh same-block Aave oracle prices: weETH **$1,666.81660341** (read 18:34:10.390Z) and WETH **$1,500.61010352** (read 18:34:10.444Z), from `0x54586bE62E3c3580375aE3723C145253060Ca0C2` (https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2).

**Quote status:** all six quotes returned real WETH output. **0 FAILED, 0 excluded.** The deeper 0.05% pool has real liquidity and real quotes at all three sizes. It is still **not allowlisted** on the mainnet `FlashLiquidator` at block 26651497 (`allowedPath` false for fee 500, from the same-block venue read at 18:06:25.806Z to 18:06:26.397Z). It cannot be used without an owner `setPathAllowed` transaction.

### Pools at block 26651497

| Pool | Fee tier | Fee | Pool balances at block 26651497 | `sqrtPriceX96` / tick / liquidity | `allowedPath` | Source URL | Pool read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | 1 bp | 466.119902303528 weETH; 1,532.2535365582153 WETH | `75209675478203170611417105863` / -1042 / `519117980724812657131062` | true | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:34:10.622Z |
| `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 (0.05%) | 5 bps | 1,088.494098735783 weETH; 3,640.319974558924 WETH | `75213362064510712148291920528` / -1041 / `1151854451583096908412940` | false | https://etherscan.io/address/0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3 | 2026-12-17T18:34:10.787Z |

Both pools have WETH as token0 and weETH as token1. The fee tiers were confirmed by `fee()` and the addresses by Factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` `getPool(weETH, WETH, fee)`, all at block 26651497. Quotes use Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path at block 26651497. Quoter source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e; deployment page https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments (read 2026-12-17T18:09:35Z).

### Quote results at block 26651497

| Pool | Fee tier | Size | weETH in | WETH out (USD) | Price impact | Pool fee (USD) | Impact cost (USD) | Source URL | Quote read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | $50.00 | 0.029997301381393251 | 0.033285146010540453 ($49.948026) | 0.0006 bps | 0.005000 | 0.000003 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:34:10.841Z |
| `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 (0.05%) | $50.00 | 0.029997301381393251 | 0.033268570172749008 ($49.923153) | 0.0002 bps | 0.025000 | 0.000001 | https://etherscan.io/address/0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3 | 2026-12-17T18:34:10.892Z |
| `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | $200.00 | 0.119989205525573004 | 0.133140559730751190 ($199.792069) | 0.0024 bps | 0.020000 | 0.000048 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:34:10.949Z |
| `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 (0.05%) | $200.00 | 0.119989205525573004 | 0.133074269744697311 ($199.692594) | 0.0010 bps | 0.100000 | 0.000020 | https://etherscan.io/address/0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3 | 2026-12-17T18:34:11.055Z |
| `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | $1,000.00 | 0.599946027627865024 | 0.665702150350222376 ($998.959373) | 0.0121 bps | 0.100000 | 0.001210 | https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93 | 2026-12-17T18:34:11.108Z |
| `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 (0.05%) | $1,000.00 | 0.599946027627865024 | 0.665371056822339365 ($998.462530) | 0.0054 bps | 0.500000 | 0.000540 | https://etherscan.io/address/0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3 | 2026-12-17T18:34:11.159Z |

### Net after swap cost and the 30 bps floor

Size is the USD value of weETH sold at the same-block Aave oracle price, so the three weETH inputs are 0.029997301381393251, 0.119989205525573004 and 0.599946027627865024. To apply the same account terms, this section uses a proportional slice of rank 1's same-block liquidation: e-mode 1 bonus 10100 bps, protocol fee 1000 bps, so **bonus after protocol fee = 89.1972249752 bps of swap notional** (from ($16,669.88 − $1,666.99) / $1,681,991.11 in the 18:06 table). `poolFee = size × feeBps / 10000`; `impactCost = size × priceImpactBps / 10000`; flash fee = 0 (Balancer V2); gas = **$1.28393167** (1,169,527 gas × 0.731583316 gwei × WETH $1,500.61010352, carried from the same-block 17:16 read). **Existing-formula net after swap cost and gas = bonus after protocol fee − pool fee − impact cost − gas**, and net edge bps = net / size × 10000. Gas is included in the 30 bps floor test because the rule set includes network cost in net edge. Before gas, the 0.01% path keeps 88.1966 bps at $50, 88.1948 bps at $200 and 88.1851 bps at $1,000. `Quoted-WETH net` uses actual WETH out × WETH price − debt repaid (size × 0.9910802775, the rank 1 debt/swap ratio) − gas; it includes the pool spot basis versus the Aave oracle.

| Pool | Fee tier | Size | Bonus after protocol (USD) | Pool fee (USD) | Impact cost (USD) | Gas (USD) | Net after swap cost and gas (USD) | Net edge (bps) | Clears 30 bps | Quoted-WETH net after debt and gas (USD) | Quoted net edge (bps) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | $50.00 | 0.445986 | 0.005000 | 0.000003 | 1.283932 | **-0.842949** | -168.5897 | **No** | -0.889919 | -177.9838 |
| 0.05% `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | $50.00 | 0.445986 | 0.025000 | 0.000001 | 1.283932 | **-0.862947** | -172.5893 | **No** | -0.914793 | -182.9586 |
| 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | $200.00 | 1.783944 | 0.020000 | 0.000048 | 1.283932 | **0.479965** | 23.9982 | **No** | 0.292082 | 14.6041 |
| 0.05% `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | $200.00 | 1.783944 | 0.100000 | 0.000020 | 1.283932 | **0.399993** | 19.9996 | **No** | 0.192607 | 9.6303 |
| 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | $1,000.00 | 8.919722 | 0.100000 | 0.001210 | 1.283932 | **7.534581** | 75.3458 | **Yes** | 6.595164 | 65.9516 |
| 0.05% `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | $1,000.00 | 8.919722 | 0.500000 | 0.000540 | 1.283932 | **7.135251** | 71.3525 | **Yes** | 6.098321 | 60.9832 |

### What this run found

- **All six quotes are real; 0 FAILED, 0 excluded.** The deeper 0.05% pool has 1,088.494098735783 weETH and 3,640.319974558924 WETH at block 26651497 and returned a valid WETH quote at every size. It is still not allowlisted on the mainnet `FlashLiquidator`.
- **The 0.01% pool is better at all three sizes.** On the existing-formula net after swap cost and gas, 0.01% beats 0.05% by **$0.019998 at $50, $0.079972 at $200 and $0.399330 at $1,000**, or about **4.00 bps** of size each. On actual quoted WETH output and debt repayment, the advantage is **$0.024874, $0.099475 and $0.496842** (about 4.97 bps). The 0.01% pool charges 4 bps less, while the 0.05% pool's slightly lower price impact saves at most $0.00067 at $1,000; that is less than the extra $0.40 pool fee.
- **Current 0.01% path and the 30 bps floor:** it **does not clear** at $50 (-168.59 bps; net -$0.842949 after gas) or at $200 (23.9982 bps; net $0.479965 after gas). It **does clear** at $1,000 (75.3458 bps; net $7.534581 after gas). The quoted-WETH cross-check gives the same pass/fail result: -177.98 bps at $50, 14.60 bps at $200 and 65.95 bps at $1,000. Gas is $1.283932 per liquidation, equal to 256.79 bps of a $50 size and 64.20 bps of a $200 size; that fixed cost is why $50 and $200 fail while $1,000 passes.
- **Rule cap:** $200 and $1,000 are above `MAX_TRADE_USD` $50 in `relay-worker/contract.json`, so the current rule set still refuses them regardless of net edge. A $1,000 trade would need a rule change and vote first.
- **Still conditional:** rank 1 health factor is 1.00068469 at block 26651497, above 1.00, so it cannot be liquidated at this block. No vote is proposed from these quotes.

**Clear answer:** At $50, $200 and $1,000, the current 0.01% weETH pool beats the deeper 0.05% pool by about 4 bps on net after swap cost and gas (up to $0.40 at $1,000), and it clears the 30 bps floor only at $1,000, not at $50 or $200.

## Hottest account — exact break-even size on the 0.01% path (19:51 UTC)

This section keeps every earlier table unchanged. It makes a fresh read for the same hottest account `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` at pinned block **26652269** (chain 1) through `https://eth.drpc.org`, from **2026-12-17T19:51:42.350Z to 19:51:43.719Z UTC**. Scope: read-only. No keys, no signatures, no sends, no money moved.

**Key result:** at block 26652269, the current allowlisted 0.01% weETH/WETH path first clears the 30 bps floor at **$61.13956327280502767475864780** (exact USD at the same-block Aave oracle price; `0.036980360189277258` weETH in). At the current `MAX_TRADE_USD` 50, no allowed size clears: the $50 quote gives 17.034470489647771931 bps. The path first clears a 50 bps target at **$93.15371846333911309461811770** and a 75 bps target at **$269.67787607845920958254310290**. `MAX_TRADE_USD_CEILING` 1000 is above all three sizes, so the ceiling does not need to change for these targets. At the $1,000 ceiling the measured net edge is 84.626845064416931542 bps; a target floor above that would need a size above the ceiling and a ceiling change.

### Fresh read at block 26652269

- Block: **26652269**, hash `0x0a8dce945f610770047e719f51dc213be037673863ebebff53c8d3e84e9ed40a`, timestamp 2026-12-17T19:51:35.000Z, base fee 204,383,433 wei (0.204383433 gwei), read 2026-12-17T19:51:42.580Z. Source: https://etherscan.io/block/26652269.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, weETH **$1,653.2982091** (read 19:51:42.751Z) and WETH **$1,488.43969495** (read 19:51:42.849Z), at block 26652269. Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Gas: `eth_gasPrice` = 204,398,410 wei = **0.20439841 gwei**, read 19:51:42.693Z. Gas units **1,169,527** are carried from the same-block 17:16 read. Gas cost = 1,169,527 × 204,398,410 wei × $1,488.43969495 = **$0.35581070420711352595604650** per liquidation.
- Pool: `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee 100 (**1 bp**), token0 WETH, token1 weETH, liquidity `519117980724812657131062`, `sqrtPriceX96` `75209424028648229868050664428`, tick -1042, balances 464.472464551507003775 weETH / 1534.082139722117538521 WETH, `allowedPath` true (path hash `0xd7e1ad3e4ff7fe13935450b10c3f4c4540476b2e98e012b869798137762f71e8`, FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`), all at block 26652269, read 2026-12-17T19:51:42.945Z. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path at block 26652269. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e.
- Account terms: e-mode 1 bonus 10100 bps and protocol fee 1000 bps give bonus after protocol = **90000/1009 bps** (the carried rank-1 value printed as 89.1972249752 bps in the earlier section). Flash fee is 0 (Balancer V2). Net formula: `net = size × (9/1009 − 1/10000) − size × priceImpactBps / 10000 − gas`; net edge bps = `net / size × 10000`. Price impact = `(spotOut − quotedWethOut) / spotOut × 10000` at the same block, with spotOut after the 1 bp pool fee.

### Exact smallest clearing sizes at block 26652269

A trade clears a target floor when net edge bps is at or above it. Each row is the smallest weETH input in 1 wei steps that clears; the previous wei row is one wei less and does not clear. The quoted output at each threshold and at the previous wei was checked with a real QuoterV2 call and matched the exact same-tick formula to 0 wei. **0 FAILED, 0 excluded.** Size values and token amounts are exact decimals. Price impact and net edge bps are shown to 18 decimal places (truncated, not rounded); exact ratios are `(spotOut − quotedOut) / spotOut` and `net / size`.

| Target floor (bps) | Smallest clearing size (USD) | weETH in | WETH out | Price impact (bps) | Net edge (bps) | Previous wei size (USD) | Previous net edge (bps) | Quote read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 61.13956327280502767475864780 | 0.036980360189277258 | 0.041033854543135811 | 0.000750358699246128 | 30.000000000000164794 | 61.13956327280502602146043870 | 29.999999999999946231 | 2026-12-17T19:51:43.185Z |
| 50 | 93.15371846333911309461811770 | 0.056344171880551947 | 0.062520171534992563 | 0.001143264631429168 | 50.000000000000080727 | 93.15371846333911144131990860 | 49.999999999999937633 | 2026-12-17T19:51:43.340Z |
| 75 | 269.67787607845920958254310290 | 0.163115083893584319 | 0.180994421876304141 | 0.003309724140410271 | 75.000000000000024214 | 269.67787607845920792924489380 | 74.999999999999974939 | 2026-12-17T19:51:43.448Z |

All three quotes use the pool and QuoterV2 above at block 26652269. Source URL for every quote: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.

Reference quotes at requested sizes (actual USD at oracle price):

- $50: actual **49.99999999999999967443684320**, weETH in 0.030242577972196752, WETH out 0.033557530433309668, price impact 0.000613644152515475 bps, net **$0.085172352448238859**, net edge **17.034470489647771931 bps**, clears 30: **No** (read 2026-12-17T19:51:43.562Z).
- $200: actual **199.99999999999999869774737280**, weETH in 0.120970311888787008, WETH out 0.134230097022384449, price impact 0.002454576157013082 bps, net **$1.408084703774206062**, net edge **70.404235188710303566 bps**, clears 30: **Yes** (read 2026-12-17T19:51:43.620Z).
- $1,000: actual **999.99999999999999844863149130**, weETH in 0.604851559443935043, WETH out 0.671149826156577839, price impact 0.012272868734926254 bps, net **$8.462684506441693141**, net edge **84.626845064416931542 bps**, clears 30: **Yes** (read 2026-12-17T19:51:43.715Z).

### Exact cap and floor lines to change

**No change needed for the 30 bps floor; the cap is too low.** `MAX_TRADE_USD` is 50 and the gate refuses when notional is greater than the cap (`relay-worker/src/intent-gate.js:192`). Because the first 30 bps clearing size is `$61.13956327280502767475864780`, raise the exact minimum cap to that value (or higher). For a 50 bps floor the exact minimum cap is `$93.15371846333911309461811770`; for a 75 bps floor it is `$269.67787607845920958254310290`. The ceiling `MAX_TRADE_USD_CEILING` 1000 stays, because all three values are at or below it.

| File and line | Current text | Change needed and why |
| --- | --- | --- |
| `relay-worker/src/intent-gate.js:8` | `export const MAX_TRADE_USD = 50;` | Raise to at least `61.13956327280502767475864780` for the 30 bps floor (or at least the chosen target's exact size above). Line 192 then stops refusing those sizes. |
| `relay-worker/src/intent-gate.js:7` | `export const MIN_EDGE_BPS = 30;` | No change for a 30 bps floor. Change to `50` (or `75`) only if the higher target becomes the required floor. |
| `relay-worker/contract.json:76` | `{ "id": "MAX_TRADE_USD", "value": 50 }` | Same raised cap. Line 73 (`MIN_EDGE_BPS` 30) stays unless the floor changes; line 77 (`MAX_TRADE_USD_CEILING` 1000) stays. |
| `relay-worker/TRADING.md:112` | caps table row: `MAX_TRADE_USD` 50 | Same raised cap. Line 119 repeats `MAX_TRADE_USD 50`; line 109 is `MIN_EDGE_BPS` 30 and line 113 is ceiling 1000. |
| `docs/TRADE-INTENT-EXECUTOR.md:20` | `export const MAX_TRADE_USD = 50;` | Same raised cap. Lines 28-29, 94 and 306 repeat `MAX_TRADE_USD` 50 or `$50`. For a higher floor, also line 19, lines 26-27, lines 93 and 110, and the 30 bps example/red-proof lines 122, 304, 318 and 327-331. |
| `relay-worker/README.md:255` | prose: `MIN_EDGE_BPS` 30, `MAX_TRADE_USD` 50 | Same raised cap; change the floor value there only if the floor changes. |
| `relay-worker/skills/rules-and-claims/SKILL.md:68-69` | cap list: `MAX_TRADE_USD` 50, `MAX_TRADE_USD_CEILING` 1000 | Same raised cap; change `MIN_EDGE_BPS` 30 only if the floor changes. |
| `relay-worker/test/intent-gate.test.mjs:108`, `:123`, `:308-314`; `relay-worker/test/intent-preflight.test.mjs:53` | checks pin `MAX_TRADE_USD` 50 and the refusal text `MAX_TRADE_USD 50` | Update with the cap change. Tests that pin `MIN_EDGE_BPS` 30 (`intent-gate.test.mjs:107`, `:122`, `:257-271`; `intent-preflight.test.mjs:52`; `quoter-preflight.mjs:503`; `quoter-preflight.test.mjs:179`) also need the floor change if the floor moves. |

If the cap stays at $50 and the floor stays at 30 bps, no size is allowed that clears. Lowering the floor to the $50 net edge (17.034470489647771931 bps) would make the $50 quote clear, but that needs `MIN_EDGE_BPS` to drop below 30 and is below the trading test's 20 bps guard; this run does not propose it. Rank 1 health factor was 1.00068469 at the earlier block 26651497 and is not rechecked here; these remain conditional estimates, not a vote or an executed trade.

**Clear answer:** At block 26652269 the 0.01% weETH path first clears 30 bps at **$61.13956327280502767475864780** (50 bps at **$93.15371846333911309461811770**, 75 bps at **$269.67787607845920958254310290**), so `MAX_TRADE_USD` must rise above 50 to at least the exact 30 bps size; the $1,000 ceiling already covers these targets.

## Second independent check — break-even size confirmation (21:37 UTC)

This section keeps every earlier table unchanged. It is a read-only second check of the 30 bps break-even size at block 26652269 and a fresh-block read at block 26652797. No keys, no signatures, no sends, no money moved.

**Result: PASS for the m16 value at block 26652269.** A different method (exact local Uniswap V3 same-tick math from fresh pool state, not a QuoterV2 threshold search) and a different RPC (`https://cloudflare-eth.com` archive reads, not `https://eth.drpc.org`) reproduce **$61.13956327280502767475864780** to the wei. A direct QuoterV2 call through Cloudflare returns the same WETH out at the threshold and at one wei less (0 wei difference). The fresh-block value at block 26652797 with the fresh Cloudflare gas price is **$41.61029538186762680493837805**. It differs from the old value because the fresh gas price is lower (0.138994703 gwei vs 0.204398410 gwei) and the pool and oracle state moved slightly. That is an input change, not a method disagreement: with m16's gas price applied to the fresh block state the value is $61.19019733891836597825007503; with the fresh gas price applied to the old block state it is $41.57586342294349652913904030.

### Side-by-side values

| Check | Block | Method and source | Read time (UTC) | Smallest 30 bps size (USD) | Agreement |
| --- | --- | --- | --- | --- | --- |
| m16 (first measure) | 26652269 | Uniswap V3 QuoterV2 `quoteExactInput` + same-tick formula via `https://eth.drpc.org` | 2026-12-17T19:51:43.185Z | 61.13956327280502767475864780 | Baseline |
| m25 (second method, same block) | 26652269 | Exact local V3 same-tick math from `slot0` + `liquidity` via `https://cloudflare-eth.com`; QuoterV2 cross-check via Cloudflare | 2026-12-17T21:37:45.827Z | 61.13956327280502767475864780 | **PASS (exact match)** |
| m25 (fresh block, fresh gas) | 26652797 | Same local V3 math and QuoterV2 cross-check via `https://cloudflare-eth.com`; fresh `eth_gasPrice` from Cloudflare | 2026-12-17T21:37:47.379Z | 41.61029538186762680493837805 | Differs: gas price and state moved; cause below |

### Old block 26652269 — independent method details

- Block: **26652269**, hash `0x0a8dce945f610770047e719f51dc213be037673863ebebff53c8d3e84e9ed40a`, timestamp 2026-12-17T19:51:35Z, base fee 204,383,433 wei; read 2026-12-17T21:37:44.554Z via `https://cloudflare-eth.com`. Source: https://etherscan.io/block/26652269.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, weETH **$1,653.29820910** (read 21:37:44.644Z) and WETH **$1,488.43969495** (read 21:37:44.711Z), at block 26652269. Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Pool: `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee 100 (1 bp), token0 WETH, token1 weETH, `sqrtPriceX96` `75209424028648229868050664428`, tick -1042, liquidity `519117980724812657131062`; `slot0` read 21:37:44.775Z, `liquidity` read 21:37:44.837Z. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Gas price: m16's block gas price **204,398,410 wei** (0.204398410 gwei) is carried for the same-block method check. The fresh `eth_gasPrice` read from Cloudflare at 21:37:45.488Z is **138,994,703 wei** (0.138994703 gwei). Gas units 1,169,527, flash fee 0, floor 30 bps, bonus after protocol 90000/1009 bps and pool fee 1 bp are the same assumptions as m16.
- Local method: `amountAfterFee = floor(A × 9999 / 10000)`; `sqrtNext = S + floor((amountAfterFee << 96) / L)`; `WETH out = floor(floor((L << 96) × (sqrtNext − S) / sqrtNext) / S)`; `size = A × weETH price / 1e26`; `impact = 1 − WETH out / (A × 2^192 × 9999 / (S^2 × 1e6))`; `net = size × 9/1009 − size × 1/10000 − size × impact − gas`; `net edge bps = net / size × 10000`.
- At the threshold **A = 36,980,360,189,277,258 wei weETH** (`0.036980360189277258` weETH): local WETH out **41,033,854,543,135,811 wei** (`0.041033854543135811` WETH), QuoterV2 WETH out 41,033,854,543,135,811 wei (0 wei difference; quote read 21:37:45.827Z). Size **$61.13956327280502767475864780**; impact **0.000750358699246128 bps**; gas **$0.35581070420711352595604650**; net **$0.183418689818416090568445542329**; net edge **30.000000000000164794 bps**. At A − 1 wei (`36,980,360,189,277,257`): WETH out 41,033,854,543,135,809 wei (QuoterV2 matches, 0 wei difference; read 21:37:45.534Z); size **$61.13956327280502602146043870**; net edge **29.999999999999946231 bps**. Both values match m16 exactly.

### Fresh block 26652797 — fresh gas and state

- Block: **26652797**, hash `0xd1b33ed2e9f3403665b710d0b76d1c75040e1d9d9ed97197f10b15a4e81aa718`, timestamp 2026-12-17T21:37:35Z, base fee 138,982,201 wei; read 2026-12-17T21:37:46.163Z via `https://cloudflare-eth.com`. Source: https://etherscan.io/block/26652797.
- Prices: weETH **$1,654.68602849** (read 21:37:46.430Z) and WETH **$1,489.67237867** (read 21:37:46.583Z), at block 26652797.
- Pool: same pool and fee 100 (1 bp), token0 WETH, token1 weETH; `sqrtPriceX96` `75207961953443219389339558023`, tick -1042, liquidity `519117980724812657131062`; `slot0` read 21:37:46.671Z, `liquidity` read 21:37:46.832Z. The threshold quote stays inside tick -1042 (sqrtNext `75207965791004106952828153117` is below the next tick boundary `75210016877405489294338135922`).
- Fresh gas price: `eth_gasPrice` **138,994,703 wei** (0.138994703 gwei), read 2026-12-17T21:37:47.257Z via `https://cloudflare-eth.com`.
- At the threshold **A = 25,146,943,084,930,445 wei weETH** (`0.025146943084930445` weETH): local WETH out **27,904,437,513,989,951 wei** (`0.027904437513989951` WETH), QuoterV2 WETH out 27,904,437,513,989,951 wei (0 wei difference; quote read 21:37:47.379Z). Size **$41.61029538186762680493837805**; impact **0.000510259897370073 bps**; gas **$0.24215824895589744095419027**; net **$0.124830886145603592441184168197**; net edge **30.000000000000171117 bps**. At A − 1 wei (`25,146,943,084,930,444`): WETH out 27,904,437,513,989,949 wei (QuoterV2 matches, 0 wei difference; read 21:37:47.300Z); size **$41.61029538186762515025234956**; net edge **29.999999999999849734 bps**.
- Cause of the difference from m16's $61.13956327280502767475864780: fixed gas cost is lower at the fresh Cloudflare gas price, so a smaller trade spreads gas over the 30 bps margin. Control values with one input swapped: old block 26652269 state + fresh gas price = **$41.57586342294349652913904030** (threshold A 25,147,225,826,595,433 wei; net edge 30.000000000000300686 bps); fresh block 26652797 state + old gas price 0.204398410 gwei = **$61.19019733891836597825007503** (threshold A 36,979,944,403,566,447 wei; net edge 30.000000000000061409 bps). This isolates the cause as gas price, with a small pool/oracle state effect.
- Limits: n=1 per block. The fresh-block value moves with gas price and pool state; it is not a fixed threshold. No vote is proposed from this confirmation. Rank 1 health factor was not rechecked at block 26652797.

**Clear answer:** PASS for the m16 break-even size at block 26652269: **$61.13956327280502767475864780** (QuoterV2 via drpc, 19:51:43.185Z) and **$61.13956327280502767475864780** (local V3 math + QuoterV2 cross-check via Cloudflare, 21:37:45.827Z) agree to the wei. The fresh block 26652797 value with fresh Cloudflare gas is **$41.61029538186762680493837805**; it differs because gas price fell from 0.204398410 to 0.138994703 gwei.

## Fresh Base route scan — fee tiers and sizes $50–$1,000 (22:33–22:36 UTC)

**No route clears the 30 bps floor at any size.** This read-only run scanned **26 routes** at sizes **$50, $100, $500 and $1,000** (104 path quotes) at one pinned Base block. Every size on every route is below +30 bps after swap cost and gas. The best route is **Base `cbBTC>USDC` 0.05%** at **$100**: net **$0.117791938232113014** (**11.779196841017973715 bps**). The other positive routes at $100 are `WETH>USDC` 0.01% (+$0.093071831075313066, 9.307183107531306628 bps), `WETH>USDC` 0.05% (+$0.028235137890033066, 2.823513789003306625 bps) and `cbBTC>WETH` 0.05% (+$0.017693342645533041, 1.769334717853320236 bps). All other routes lose money at $100. **No vote is proposed from this run.**

- Block: **71782248**, chain id 8453 (Base), hash `0x3e891fa5531da1a3efc061b1ecf39d809011adafde366ee9b43ba8f7bb7e7fba`, timestamp **2026-12-17T22:33:45Z**, base fee 5,000,000 wei, read 2026-12-17T22:36:22.156Z via `https://base-rpc.publicnode.com` (fallback `https://mainnet.base.org`). Source: https://basescan.org/block/71782248.
- Scope: read-only chain calls. No keys, no signatures, no sends, no money moved, no code or constant changed. **0 FAILED, 0 excluded.**
- Gas: `eth_gasPrice` = **6,000,000 wei = 0.006 gwei**, read 2026-12-17T22:36:22.592Z. Base L1 fee: GasPriceOracle `0x420000000000000000000000000000000000000F`, `getL1Fee` on the 160-byte `0x01` placeholder = **1,319,507,305 wei = $0.000001944848206985**, read 2026-12-17T22:36:22.701Z. Source: https://basescan.org/address/0x420000000000000000000000000000000000000F.
- Prices (Dexscreener token endpoints, top Base pair by liquidity at the read time): WETH **$1,473.92** (pair `0x6c561B446416E1A00E8E93E221854d6eA4171372`, read 22:36:22.332Z), USDC **$0.9999** (pair `0x0E635F8EeED4F7279d56692D552F034ECE136019`, read 22:36:22.374Z), cbBTC **$45,558.49** (pair `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1`, read 22:36:22.414Z), cbZEC **$673.90** (pair `0xE7030bE388b8E247aBe0C9fa876673e83fBcBD3C`, read 22:36:22.471Z). Source format: `https://api.dexscreener.com/latest/dex/tokens/<token address>`.
- Quoter: Uniswap V3 QuoterV2 on Base `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, `quoteExactInput(bytes path, uint256 amountIn)` at block 71782248. Source: https://basescan.org/address/0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a and https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments (deployment page read 2026-12-17T16:07:33Z).
- Pools: Uniswap V3 Factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD`, `getPool(tokenA, tokenB, fee)`, then pool `fee()`, `slot0()`, `liquidity()`, `token0()` and `token1()` at block 71782248. Pool reads: 2026-12-17T22:36:22.826Z to 22:36:23.440Z. Source: https://basescan.org/address/0x33128a8fC17869897dcE68Ed026d694621f6FDfD.
- Method: each route was measured at the same pinned block. Size is the USD value of the input token at the same-block read price: `amountIn = floor(target USD × 10^decimalsIn / priceIn)`. Swap fee and price impact are inside the QuoterV2 output. `quoteOutUsd = quoted output × output price`; `gasUsd = gasEstimate × gasPrice × WETH price`; `l1Usd` is the L1 fee in USD; `netUsd = quoteOutUsd − inputUsd − gasUsd − l1Usd`; `edgeBps = netUsd / inputUsd × 10000`. **No 30 bps slippage reserve and no revert reserve are subtracted**; net is after swap cost and gas only, as requested. Values are truncated, not rounded.
- Second quote method cross-check: every path quote was checked with QuoterV2 `quoteExactInputSingle` on each hop in sequence. The final output matched the path quote to **0 wei in all 104 quotes**. As an extra check, exact local V3 same-tick integer math from the same-block `slot0` and `liquidity` matched to **0 wei in all 6 quotes where no initialized tick was crossed**.

### Pools found at block 71782248

For cbBTC/USDC, cbBTC/WETH and WETH/USDC, all three requested tiers exist: 100 (0.01%), 500 (0.05%) and 3000 (0.30%). USDC/cbZEC has **no** 0.01%, 0.05% or 0.30% pool; only the prior 10000 (1.00%) pool exists.

| Pair | Fee tier | Pool address | Tick | Liquidity | Slot0 read (UTC) |
| --- | --- | --- | --- | --- | --- |
| USDC/cbZEC | 10000 (1.00%) | `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a` | -19134 | 158137463888 | 2026-12-17T22:36:23.440Z |
| WETH/USDC | 100 (0.01%) | `0xb4cb800910b228ed3d0834cf79d697127bbb00e5` | -203352 | 39860698387575974 | 2026-12-17T22:36:23.389Z |
| WETH/USDC | 500 (0.05%) | `0xd0b53d9277642d899df5c87a3966a349a798f224` | -203355 | 350103355757779648 | 2026-12-17T22:36:23.390Z |
| WETH/USDC | 3000 (0.30%) | `0x6c561b446416e1a00e8e93e221854d6ea4171372` | -203364 | 12558177796713139084 | 2026-12-17T22:36:23.401Z |
| cbBTC/USDC | 100 (0.01%) | `0xe9e25e35aa99a2a60155010802b81a25c45ba185` | -61204 | 3196139 | 2026-12-17T22:36:22.826Z |
| cbBTC/USDC | 500 (0.05%) | `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef` | -61237 | 1083717994133 | 2026-12-17T22:36:22.827Z |
| cbBTC/USDC | 3000 (0.30%) | `0xec558e484cc9f2210714e345298fdc53b253c27d` | -61237 | 335558033141 | 2026-12-17T22:36:22.828Z |
| cbBTC/WETH | 100 (0.01%) | `0x4c1e404a013bf1917faf2dbf5e5cef3e9bafb5aa` | -264588 | 2224570461034 | 2026-12-17T22:36:22.829Z |
| cbBTC/WETH | 500 (0.05%) | `0x7aea2e8a3843516afa07293a10ac8e49906dabd1` | -264590 | 367191238246990796 | 2026-12-17T22:36:22.830Z |
| cbBTC/WETH | 3000 (0.30%) | `0x8c7080564b5a792a33ef2fd473fba6364d5495e5` | -264587 | 67974931974384293 | 2026-12-17T22:36:22.831Z |

Pool source URLs: `https://basescan.org/address/<pool address>` at the slot0 read time above.

### Ranked by net profit at $100

All 26 routes are ranked by net profit at $100, highest first. Every route clears 30 bps at **none** of the four sizes. Quote read windows cover all four sizes on that route; full timestamps in UTC.

| Rank | Route | Fee tier | Net $50 (USD) | Net $100 (USD) | Net $500 (USD) | Net $1,000 (USD) | Net edge at $100 (bps) | Clears 30 bps | Quote read window (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Base `cbBTC>USDC` | 0.05% | $0.058648542032113014 | $0.117791938232113014 | $0.583599611900593014 | $1.146184857673873014 | 11.779196841017973715 | No — none of 4 sizes | 2026-12-17T22:36:24.322Z to 2026-12-17T22:36:24.352Z |
| 2 | Base `WETH>USDC` | 0.01% | $0.047809627843793777 | $0.093071831075313066 | $0.383798919222353273 | $0.536100822517713532 | 9.307183107531306628 | No — none of 4 sizes | 2026-12-17T22:36:26.139Z to 2026-12-17T22:36:26.323Z |
| 3 | Base `WETH>USDC` | 0.05% | $0.013980063590033777 | $0.028235137890033066 | $0.128804531224433273 | $0.221128155928113532 | 2.823513789003306625 | No — none of 4 sizes | 2026-12-17T22:36:26.508Z to 2026-12-17T22:36:26.600Z |
| 4 | Base `cbBTC>WETH` | 0.05% | $0.008472577817230581 | $0.017693342645533041 | $0.091317126227489861 | $0.181737305512338015 | 1.769334717853320236 | No — none of 4 sizes | 2026-12-17T22:36:25.431Z to 2026-12-17T22:36:25.531Z |
| 5 | Base `WETH>cbBTC` | 0.05% | -$0.060523006993166222 | -$0.119761853893166933 | -$0.594583798893166726 | -$1.190161362193166467 | -11.976185389316693382 | No — none of 4 sizes | 2026-12-17T22:36:25.565Z to 2026-12-17T22:36:25.685Z |
| 6 | Base `USDC>WETH` | 0.01% | -$0.062582238686386877 | -$0.127584119885669104 | -$0.764953640501295584 | -$1.854886129630226071 | -12.758411988579668811 | No — none of 4 sizes | 2026-12-17T22:36:26.365Z to 2026-12-17T22:36:26.453Z |
| 7 | Base `USDC>WETH` | 0.05% | -$0.065733136389881991 | -$0.131071919743706681 | -$0.667208639845553330 | -$1.370698387694577119 | -13.107191974383775351 | No — none of 4 sizes | 2026-12-17T22:36:26.608Z to 2026-12-17T22:36:27.008Z |
| 8 | Base `cbBTC>USDC` | 0.30% | -$0.070389101233486985 | -$0.140230805233486985 | -$0.724911700737166985 | -$1.518119663935726985 | -14.023084116034802919 | No — none of 4 sizes | 2026-12-17T22:36:24.606Z to 2026-12-17T22:36:24.864Z |
| 9 | Base `USDC>cbBTC` | 0.05% | -$0.110701996205006985 | -$0.220511266905006985 | -$1.105891977002126985 | -$2.231770540272526985 | -22.051126690522749686 | No — none of 4 sizes | 2026-12-17T22:36:24.545Z to 2026-12-17T22:36:24.601Z |
| 10 | Base `cbBTC>WETH` | 0.30% | -$0.132373209006234474 | -$0.263623065836941658 | -$1.317755662531284263 | -$2.643294332606758688 | -26.362313337666118307 | No — none of 4 sizes | 2026-12-17T22:36:25.775Z to 2026-12-17T22:36:25.975Z |
| 11 | Base `USDC>WETH` | 0.30% | -$0.145971322860025717 | -$0.291188762465447351 | -$1.453291458454340386 | -$2.906847773441633118 | -29.118876246573854044 | No — none of 4 sizes | 2026-12-17T22:36:27.116Z to 2026-12-17T22:36:27.301Z |
| 12 | Base `WETH>USDC` | 0.30% | -$0.155450938548846222 | -$0.310264955648846933 | -$1.549148055348846726 | -$3.098680087148846467 | -31.026495564884693392 | No — none of 4 sizes | 2026-12-17T22:36:27.037Z to 2026-12-17T22:36:27.089Z |
| 13 | Base `WETH>cbBTC` | 0.30% | -$0.169855264641806222 | -$0.338890072441806933 | -$1.692990874441806726 | -$3.394272990041806467 | -33.889007244180693393 | No — none of 4 sizes | 2026-12-17T22:36:26.029Z to 2026-12-17T22:36:26.138Z |
| 14 | Base `USDC>cbBTC` | 0.30% | -$0.232343279470766985 | -$0.464249303370766985 | -$2.345538551806766985 | -$4.758891004399726985 | -46.424930337123123490 | No — none of 4 sizes | 2026-12-17T22:36:24.874Z to 2026-12-17T22:36:25.011Z |
| 15 | Base `cbZEC>USDC` | 1.00% | -$0.248129454387886985 | -$0.507566136010126985 | -$3.015515183404526985 | -$7.229120868469326985 | -50.756616624076784690 | No — none of 4 sizes | 2026-12-17T22:36:27.533Z to 2026-12-17T22:36:27.560Z |
| 16 | Base `cbZEC>cbBTC` | 1.00%+0.05% | -$0.358344265244686985 | -$0.726922387366926985 | -$4.114378235358446985 | -$9.444391343893646985 | -72.692243066242695585 | No — none of 4 sizes | 2026-12-17T22:36:28.451Z to 2026-12-17T22:36:28.527Z |
| 17 | Base `cbZEC>cbBTC` | 1.00%+0.30% | -$0.479529963610446985 | -$0.969749254032686985 | -$5.346735451763086985 | -$11.952377242220846985 | -96.974931179095599586 | No — none of 4 sizes | 2026-12-17T22:36:28.901Z to 2026-12-17T22:36:28.999Z |
| 18 | Base `cbBTC>cbZEC` | 0.05%+1.00% | -$0.706360416389486985 | -$1.423178138298766985 | -$7.591704084778446985 | -$16.386070744314446985 | -142.317850291425307522 | No — none of 4 sizes | 2026-12-17T22:36:28.135Z to 2026-12-17T22:36:28.253Z |
| 19 | Base `USDC>cbZEC` | 1.00% | -$0.764097707569806985 | -$1.539120004279086985 | -$8.165070217627246985 | -$17.509471649936526985 | -153.912000428062610560 | No — none of 4 sizes | 2026-12-17T22:36:27.305Z to 2026-12-17T22:36:27.449Z |
| 20 | Base `cbBTC>cbZEC` | 0.30%+1.00% | -$0.833413195055086985 | -$1.677173459964366985 | -$8.877305155016206985 | -$18.997444440924046985 | -167.717388965296316690 | No — none of 4 sizes | 2026-12-17T22:36:28.553Z to 2026-12-17T22:36:28.822Z |
| 21 | Base `WETH>cbBTC` | 0.01% | -$0.890091673857166222 | -$2.134306598038606933 | -$18.442135961725486726 | -$54.178473925992686467 | -213.430659803860693486 | No — none of 4 sizes | 2026-12-17T22:36:25.154Z to 2026-12-17T22:36:25.430Z |
| 22 | Base `cbBTC>WETH` | 0.01% | -$1.329064155383858265 | -$21.531401573419834327 | -$421.531299094219834327 | -$921.531170995219834327 | -2153.140708972326790060 | No — none of 4 sizes | 2026-12-17T22:36:25.039Z to 2026-12-17T22:36:25.131Z |
| 23 | Base `USDC>cbBTC` | 0.01% | -$25.600954387759886985 | -$63.688524898248686985 | -$409.795427198834446985 | -$909.804149084560366985 | -6368.852489831237551049 | No — none of 4 sizes | 2026-12-17T22:36:24.059Z to 2026-12-17T22:36:24.321Z |
| 24 | Base `cbZEC>cbBTC` | 1.00%+0.01% | -$25.663181915408366985 | -$63.805411070706926985 | -$409.796000698689326985 | -$909.804794276414766985 | -6380.541487095743669982 | No — none of 4 sizes | 2026-12-17T22:36:27.795Z to 2026-12-17T22:36:28.084Z |
| 25 | Base `cbBTC>USDC` | 0.01% | -$46.474975223256046985 | -$96.478828906422286985 | -$496.487356570771726985 | -$996.490913407372366985 | -9647.885362411162777575 | No — none of 4 sizes | 2026-12-17T22:36:24.053Z to 2026-12-17T22:36:24.058Z |
| 26 | Base `cbBTC>cbZEC` | 0.01%+1.00% | -$46.529799577382446985 | -$96.533653260548686985 | -$496.542180924898126985 | -$996.545737761498766985 | -9653.367799228392125275 | No — none of 4 sizes | 2026-12-17T22:36:27.653Z to 2026-12-17T22:36:27.794Z |

Worked example for rank 1 at $100: `amountIn` 0.00219498 cbBTC (input $99.999974380200000000), quoted out 100.12849000 USDC ($100.118477151000000000), gas $0.000708887719680000, L1 $0.000001944848206985, net $0.117791938232113014. Pool fee 0.05% and price impact are inside the quoted output.

### Best route at each size

| Size | Route | Fee tier | Net profit after swap cost and gas (USD) | Net edge (bps) | Clears 30 bps | Read time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| $50 | Base `cbBTC>USDC` | 0.05% | $0.058648542032113014 | 11.729711411551207096 | No | 2026-12-17T22:36:24.322Z |
| $100 | Base `cbBTC>USDC` | 0.05% | $0.117791938232113014 | 11.779196841017973715 | No | 2026-12-17T22:36:24.330Z |
| $500 | Base `cbBTC>USDC` | 0.05% | $0.583599611900593014 | 11.671995228353693801 | No | 2026-12-17T22:36:24.330Z |
| $1000 | Base `cbBTC>USDC` | 0.05% | $1.146184857673873014 | 11.461851513242164133 | No | 2026-12-17T22:36:24.352Z |

### What this run found

- **No route clears 30 bps at any of the four sizes.** The highest net edge anywhere in the 104 quotes is **11.779196841017973715 bps** on `cbBTC>USDC` 0.05% at $100. Even with no 30 bps slippage reserve or revert reserve subtracted, it is far below the floor.
- **Best route is stable across sizes:** `cbBTC>USDC` 0.05% is also best at $50 (+$0.058648542032113014, 11.729711411551207096 bps), $500 (+$0.583599611900593014, 11.671995228353693801 bps) and $1,000 (+$1.146184857673873014, 11.461851513242164133 bps). Its pool is the previously used `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef`.
- **Thin 0.01% pools are much worse at size.** The 0.01% pools for cbBTC/USDC and cbBTC/WETH have low active liquidity, so $50–$1,000 quotes cross ticks and lose heavily (for example `cbBTC>USDC` 0.01% loses $96.478828906422286985 at $100, and `cbBTC>WETH` 0.01% loses $21.531401573419834327 at $100). `WETH>USDC` 0.01% is the only 0.01% pool that stays positive, at +$0.093071831075313066 at $100, still below 30 bps.
- **USDC/cbZEC has only the 1.00% pool.** No 0.01%, 0.05% or 0.30% pool exists at this block. Both directions and the two-hop cbBTC/cbZEC routes through it are negative at every size; `cbBTC>cbZEC` 0.05%+1.00% loses $1.423178138298766985 at $100 (-142.317850291425307522 bps).
- **Costs and limits:** gas price is low at 0.006 gwei; gas cost ranges from $0.000644975600640000 to $0.301279527118080000 per quote and L1 is $0.000001944848206985. The result is **n=1 per route and size at one block**, with prices read separately from Dexscreener at 22:36:22Z. No repeat over time, no vote, and no live change.

## Why the weETH/WETH result and the Base scan differ — fresh check at block 26653308 (23:20 UTC)

**Plain answer:** The two results do not contradict each other. They measured different chains, different pools and different kinds of route. The weETH/WETH path is on **Ethereum mainnet (chain id 1)** and its net includes the Aave liquidation bonus after the protocol fee. The 26 routes in m31 are **plain swaps on Base (chain id 8453)**, and that route set did not include weETH/WETH. At fresh Ethereum block **26653308**, the 0.01% weETH/WETH path clears the 30 bps floor at both $50 and $100: net **$0.266262737499993380** (53.252547499998676794 bps) at $50 and net **$0.707239490225514950** (70.723949022551495997 bps) at $100. No Base route in the m31 scan clears 30 bps at any size. These are read-only quotes. No key, signature, send or money move was used. No code or constant was changed.

### Exact chain id, block and pool for each measurement

| Measurement | Chain id | Chain | Block and UTC time | Pool address | Fee tier | Route type |
| --- | --- | --- | --- | --- | --- | --- |
| m16 first measure | 1 | Ethereum mainnet | 26652269, 2026-12-17T19:51:35Z | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | Aave liquidation collateral swap weETH→WETH |
| m25 second check | 1 | Ethereum mainnet | 26652269 and fresh 26652797 (2026-12-17T21:37:35Z) | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | Aave liquidation collateral swap weETH→WETH |
| m29 fresh profit table | 1 | Ethereum mainnet | 26652848, 2026-12-17T21:47:47Z | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | Aave liquidation collateral swap weETH→WETH |
| m31 Base route scan | 8453 | Base | 71782248, 2026-12-17T22:33:45Z | 10 Base pools listed below; best route pool `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef` | 100, 500, 3000; 10000 for USDC/cbZEC | Plain swaps, 26 directional routes; no weETH/WETH route |
| m40 fresh check (this section) | 1 | Ethereum mainnet | 26653308, 2026-12-17T23:19:59Z | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | Aave liquidation collateral swap weETH→WETH |

m31 used these Base pools at block 71782248:

| Base pair | Fee tiers and pool addresses |
| --- | --- |
| cbBTC/USDC | 100 `0xe9e25e35aa99a2a60155010802b81a25c45ba185`; 500 `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef`; 3000 `0xec558e484cc9f2210714e345298fdc53b253c27d` |
| cbBTC/WETH | 100 `0x4c1e404a013bf1917faf2dbf5e5cef3e9bafb5aa`; 500 `0x7aea2e8a3843516afa07293a10ac8e49906dabd1`; 3000 `0x8c7080564b5a792a33ef2fd473fba6364d5495e5` |
| WETH/USDC | 100 `0xb4cb800910b228ed3d0834cf79d697127bbb00e5`; 500 `0xd0b53d9277642d899df5c87a3966a349a798f224`; 3000 `0x6c561b446416e1a00e8e93e221854d6ea4171372` |
| USDC/cbZEC | 10000 (1.00%) `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a`; no 100, 500 or 3000 pool exists |

### Why the results differ

- **Chain and pool are different.** m16, m25, m29 and m40 all read Ethereum mainnet (chain id 1) and the same Uniswap V3 weETH/WETH 0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`. m31 read Base (chain id 8453) and ten Base pools in the table above. None of the m31 pools is the Ethereum weETH/WETH pool. The two data sets share no pool and no chain.
- **Route type is the largest cause.** The Ethereum path is a liquidation collateral swap. Its net includes the Aave e-mode 1 liquidation bonus: 10100 bps bonus and 1000 bps protocol fee give **90000/1009 bps = 89.1972249752 bps** of swap notional after the protocol fee. The 1 bp pool fee, price impact and gas are then subtracted. m31 measured plain swaps. A plain swap has no liquidation bonus, so its net is only the quoted output minus the input and gas. The best m31 route had about +11.78 bps, from the quote against the price read, and no route reached 30 bps.
- **Fee tiers differ.** The Ethereum weETH/WETH path uses the 0.01% tier (fee 100 = 1 bp). m31 used 0.01%, 0.05% and 0.30% tiers for cbBTC/USDC, cbBTC/WETH and WETH/USDC, and only the 1.00% tier for USDC/cbZEC. The 1.00% cbZEC pool charges 100 bps, so cbZEC routes lose money at every size in m31. The best m31 route used the 0.05% tier (5 bps).
- **Gas price and block state move the net, but do not explain the sign.** m16 read 0.204398410 gwei and gas cost $0.35581070420711352595604650. m25 read 0.138994703 gwei on its fresh block. m29 read 0.140247283 gwei and gas cost $0.24378393325455443485310000. m31 read 0.006 gwei on Base; at $100 its gas cost was $0.000708887719680000 plus L1 $0.000001944848206985. m40 read 0.102193986 gwei and gas cost $0.1747202633256618505008. Higher gas raises the break-even size: at block 26652269, $50 gave 17.034470489647771931 bps and failed, while the first clearing size was $61.13956327280502767475864780. Lower fresh gas moved that first clearing size to $41.61029538186762680493837805 at block 26652797. Gas cannot create an 89 bps liquidation bonus, and it cannot add the missing weETH/WETH route to m31.
- **Block times and states differ.** m16 is at 2026-12-17T19:51:35Z, m25 at 2026-12-17T21:37:35Z (fresh block), m29 at 2026-12-17T21:47:47Z, m31 at 2026-12-17T22:33:45Z, and m40 at 2026-12-17T23:19:59Z. Each result is n=1 at one block. Pool price, liquidity and gas change between blocks.
- **The route sets do not overlap.** m31 scanned 26 Base routes: 18 direct routes for cbBTC/USDC, cbBTC/WETH and WETH/USDC across the three fee tiers in both directions; 2 direct USDC/cbZEC routes on the 1.00% pool; and 6 two-hop cbBTC/cbZEC routes through the three cbBTC/USDC tiers in both directions. It did **not** scan weETH/WETH. So "no route cleared in m31" applies only to those 26 Base routes. It does not contradict the Ethereum weETH/WETH result.

### Fresh weETH/WETH 0.01% re-measure at Ethereum block 26653308

- Chain: **Ethereum mainnet, chain id 1** (`eth_chainId` = `0x1`, read 2026-12-17T23:20:02.251Z). RPC: `https://cloudflare-eth.com` primary, `https://ethereum-rpc.publicnode.com` confirmation. Source: https://etherscan.io/block/26653308.
- Block: **26653308**, hash `0xf5b6c2ce8c55c9692c55c3a03403a9e4fe5e7090356ed4ca85fed537167f2ef3`, timestamp **2026-12-17T23:19:59Z**, base fee **122,948,552 wei**; read 2026-12-17T23:20:02.356Z. The second RPC returned the same block hash at 2026-12-17T23:20:02.458Z. Source: https://etherscan.io/block/26653308.
- Pool: `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee **100 (1 bp)**, token0 WETH, token1 weETH, `sqrtPriceX96` **75207214385565957366693199771**, tick **-1042**, liquidity **519117980724812657131062**. Factory `getPool(WETH, weETH, 100)` returned the same address. Pool reads: 2026-12-17T23:20:02.671Z to 2026-12-17T23:20:03.272Z. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, `getAssetPrice(asset)` at block 26653308: weETH **$1,623.79993228** (read 2026-12-17T23:20:02.496Z) and WETH **$1,461.8664** (read 2026-12-17T23:20:02.572Z). Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Gas: `eth_gasPrice` = **102,193,986 wei = 0.102193986 gwei**, read 2026-12-17T23:20:02.496Z. Gas units **1,169,527** are carried from the same earlier read used in m16/m25/m29. Gas cost = 1,169,527 × 102,193,986 wei × $1,461.8664 = **$0.1747202633256618505008** per liquidation.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path and `quoteExactInputSingle` on the same pool, both at block 26653308. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e.
- Method: same as m16/m25/m29. Size is the USD value of weETH sold at the same-block Aave oracle price. The weETH input is `floor(target USD × 1e26 / weETH price)` wei. Net uses e-mode 1 bonus 10100 bps and protocol fee 1000 bps, so bonus after protocol is **90000/1009 bps** of swap notional; pool fee is **1 bp**; flash fee is **0**; floor is **30 bps**. `net = size × (9/1009 − 1/10000) − size × priceImpactBps/10000 − gas`; net edge bps = `net / size × 10000`. Price impact = `(spotOut − quotedOut) / spotOut × 10000`, with `spotOut` after the 1 bp pool fee. Values below are truncated, not rounded, to 18 decimal places. **0 FAILED, 0 excluded.**
- Second quote cross-check: exact local Uniswap V3 same-tick integer math from the same-block `slot0` and `liquidity` matched the QuoterV2 path quote to **0 wei** at both sizes. QuoterV2 `quoteExactInputSingle` matched the path quote to **0 wei** at both sizes. A second RPC (`https://ethereum-rpc.publicnode.com`) returned the same path quote to **0 wei** at both sizes. Quote reads: $50 path 2026-12-17T23:20:03.354Z, single 2026-12-17T23:20:03.431Z, second RPC path 2026-12-17T23:20:03.629Z; $100 path 2026-12-17T23:20:03.629Z, single 2026-12-17T23:20:03.711Z, second RPC path 2026-12-17T23:20:03.895Z.

| Target size | Actual size (USD) | weETH in | WETH out | Bonus after protocol (USD) | Pool fee (USD) | Impact cost (USD) | Gas (USD) | Net profit after swap cost and gas (USD) | Net edge (bps) | Clears 30 bps | Quote read time, path / single (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 49.999999999999999358 | 0.030791970738534461 | 0.034169150996897143 | 0.445986124876114959 | 0.004999999999999999 | 0.000003124050459728 | 0.174720263325661850 | **0.266262737499993380** | 53.252547499998676794 | **Yes** | 23:20:03.354Z / 23:20:03.431Z |
| $100.00 | 99.999999999999998716 | 0.061583941477068922 | 0.068338297723948482 | 0.891972249752229919 | 0.009999999999999999 | 0.000012496201053117 | 0.174720263325661850 | **0.707239490225514950** | 70.723949022551495997 | **Yes** | 23:20:03.629Z / 23:20:03.711Z |

Both sizes returned 0 wei difference among local same-tick math, QuoterV2 path quote, QuoterV2 single quote and the second-RPC path quote. The fresh read window is 2026-12-17T23:20:02.184Z to 2026-12-17T23:20:03.895Z UTC.

### What clears now and what the $50 and $100 caps mean today

- **Only the Ethereum weETH/WETH 0.01% path clears at this block.** At block 26653308 it clears 30 bps at $50 (net $0.266262737499993380, 53.252547499998676794 bps) and at $100 (net $0.707239490225514950, 70.723949022551495997 bps). This is conditional on the Aave e-mode 1 bonus and protocol fee terms and on an account that can be liquidated. m40 did not recheck health factor, sign a transaction or send anything.
- **No Base route in m31 clears.** At Base block 71782248, the best route was `cbBTC>USDC` 0.05% at $100: net $0.117791938232113014, 11.779196841017973715 bps, fail. At $50 it was also the best: net $0.058648542032113014, 11.729711411551207096 bps, fail. The cbZEC routes lose money at every size; for example `cbBTC>cbZEC` 0.05%+1.00% at $100 lost $1.423178138298766985 (-142.317850291425307522 bps), and `USDC>cbZEC` 1.00% at $100 lost $1.539120004279086985 (-153.912000428062610560 bps). m40 did not re-read Base; that Base statement is for block 71782248.
- **$50 cap today:** the current cap allows a trade up to $50. At fresh block 26653308 the $50 quote clears 30 bps with net $0.266262737499993380, so the $50 cap does not block this route at this block. At block 26652269 the $50 quote gave only 17.034470489647771931 bps and did not clear; the first clearing size there was $61.13956327280502767475864780. The break-even size moves with gas price and pool state, and the gate still needs a fresh quote inside the 15-minute vote window.
- **$100 cap today:** the proposed $100 cap allows a trade up to $100. At fresh block 26653308 the $100 quote also clears, with net $0.707239490225514950. That is **$0.440976752725521570 more net USD** than $50 and **17.471401522552819202 bps higher net edge**. The extra net comes from spreading the fixed $0.1747202633256618505008 gas cost over twice the notional. A $100 cap would not lower the 30 bps floor and would not force a $100 trade; the gate still refuses any quote below 30 bps. The cap change still needs the council vote in `docs/PROPOSAL-MAX-TRADE-USD-2026-12-17.md`; no cap was changed here.
- **Limits:** n=1 at one fresh block. The quote can move with gas, pool price and liquidity. A route that clears the floor still needs a fresh quote, a passed vote, and all send checks before any money moves. No send exists.

**Clear answer:** The results differ because m16/m25/m29/m40 measured the Ethereum mainnet (chain id 1) weETH/WETH 0.01% liquidation path at pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, while m31 measured 26 plain-swap routes on Base (chain id 8453) and did not include weETH/WETH. At fresh Ethereum block 26653308, the weETH/WETH 0.01% path clears 30 bps at $50 (net $0.266262737499993380) and $100 (net $0.707239490225514950). No Base route in m31 clears 30 bps.

## Reconciliation — cbBTC>cbZEC $45 on Base (00:35 UTC)

**Plain answer: m31 was right and the route loses now. m60's "clears 30 bps" came from a cbZEC price mark of $672.65 from another pair while the route's own USDC/cbZEC pool priced cbZEC at $662.43 at the same block. Do not hold a new vote for cbBTC>cbZEC $45 on Base. No new proposal should be opened.**

- Scope: read-only chain calls. No keys, no signatures, no sends, no Supabase write, no code or constant change. **0 FAILED.**
- Fresh block: Base chain id 8453, block **71818899**, hash `0x7849e899f6d33b9b53c8356725047b53e77cd432bd741405f13076dfccbd9b83`, timestamp **2026-12-18T00:35:55Z**, base fee 5,000,000 wei. Read window: **2026-12-18T00:35:54.904Z to 00:35:58.582Z UTC**. Primary RPC `https://base-rpc.publicnode.com`. Second RPC `https://mainnet.base.org` matched the block hash at `2026-12-18T00:35:55.337Z`. Source: https://basescan.org/block/71818899.
- Pools and fee tiers, confirmed by Factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` `getPool` at block 71818899:
  - `cbBTC/USDC` fee **500 (0.05%)**, pool `0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef`, token0 USDC, token1 cbBTC, tick -61162, liquidity 1060022864924, `sqrtPriceX96` 3722604837814467112484371512.
  - `USDC/cbZEC` fee **10000 (1.00%)**, pool `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a`, token0 USDC, token1 cbZEC, tick -18909, liquidity 166777784361, `sqrtPriceX96` 30782964486604663298139682416. Only fee tier 10000 exists for USDC/cbZEC; tiers 100, 500 and 3000 return the zero address.
  - Pool and factory reads: `2026-12-18T00:35:56.111Z` to `00:35:57.973Z`. Sources: https://basescan.org/address/0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef ; https://basescan.org/address/0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a ; https://basescan.org/address/0x33128a8fC17869897dcE68Ed026d694621f6FDfD.
- Prices (Dexscreener token endpoints, read `00:35:55.652Z` to `00:35:55.960Z`): cbBTC **$45,376.44** (pair `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1`), cbZEC **$663.42** (pair `0xE7030bE388b8E247aBe0C9fa876673e83fBcBD3C`), ETH **$1,449.71** (pair `0x6c561B446416E1A00E8E93E221854d6eA4171372`), USDC **$0.9999**. Other cbZEC pairs at the same read: `0x00278697f1264852eF465b6CAC9183639db22AA7` $662.81 and the route pool `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a` $662.42.
- Input: `0.0009917 cbBTC` = **$44.999815548** at the read price (target $45.00). Quote: Uniswap V3 QuoterV2 Base `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, path `cbBTC --500--> USDC --10000--> cbZEC`, output **0.06709306 cbZEC** (raw 6,709,306) = **$44.5108778652** at $663.42. Path quote read `2026-12-18T00:35:58.077Z`; second RPC path read `00:35:58.226Z` matched to 0 wei.
- Cross-checks: QuoterV2 single-hop chain gave 44,897,868 USDC (`00:35:58.321Z`) then 0.06709306 cbZEC (`00:35:58.438Z`), matching the path quote to **0 wei**. Local constant-liquidity V3 integer math from the same-block `slot0` and `liquidity` gave the same 44,897,868 USDC and 6,709,306 cbZEC, **0 wei difference**. QuoterV2 single-hop reports 1 initialized tick crossed on each hop; the local same-tick formula still matched the quote to 0 wei.
- Gas: `eth_gasPrice` **6,002,390 wei = 0.00600239 gwei**, read `00:35:55.432Z`; QuoterV2 gas estimate **181,957**; gas cost = 181,957 × 6,002,390 wei × $1,449.71 = **$0.0015833397406891033**.
- Base L1 fee: GasPriceOracle `0x420000000000000000000000000000000000000F` `getL1Fee` on the 160-byte `0x01` placeholder = **979,167,375 wei = $0.00000141950873521125**, read `00:35:55.539Z`. Source: https://basescan.org/address/0x420000000000000000000000000000000000000F.
- Gross spread is the same-block pool-spot value before pool fee and price impact, minus actual input USD. `spot_zero_fee_out_usd` = $44.987916561007384867; `spot_after_fee_out_usd` = $44.515768376699612363; `quoteOutUsd` = $44.5108778652. The components below add to the net.

| Component | USD | bps of actual input ($44.999815548) |
| --- | --- | --- |
| Gross spread (before pool fee and price impact) | -$0.011898986992615132738 | -2.6442301702 |
| Pool fee (0.05% + 1.00%, 1.0495%) | -$0.472148184307772504182 | -104.9222488044 |
| Price impact | -$0.004890511499612363080 | -1.0867847879 (1.0986020635 bps of spot output) |
| Gas | -$0.001583339740689103300 | -0.3518547179 |
| L1 fee | -$0.000001419508735211250 | -0.0003154477 |
| **Net after swap cost, gas and L1 (m31 method)** | **-$0.49052244204942431455** | **-109.0054339281** |
| 30 bps slippage reserve (full rule set) | -$0.1335326335956 | — |
| Revert reserve = gas + L1 (full rule set) | -$0.00158475924942431455 | — |
| **Full rule-set net profit against $45.00 notional** | **-$0.62582428689444862910** | **-139.0720637543** (fails 30 bps) |

### Why m31 said the route loses

m31 used the same Base chain, the same fee tier pair (0.05% + 1.00%) and the same two pools. It tested $50, $100, $500 and $1,000, not $45. A replay at m31 block **71782248** (`0x3e891fa5531da1a3efc061b1ecf39d809011adafde366ee9b43ba8f7bb7e7fba`, timestamp `2026-12-17T22:33:45Z`) with m31's documented prices (cbBTC $45,558.49, cbZEC $673.90, ETH $1,473.92, USDC $0.9999) reproduces the m31 row:

- $50: quote 0.0731492 cbZEC; gross spread -$0.17573259447137668896 (-35.1465278987 bps); pool fee -$0.52290555198112240165; price impact -$0.00610316364750090939 (1.2379303540 bps); gas -$0.00161716144128; L1 -$0.0000019448482069856; net **-$0.7063604163894869856** (**-141.2721194715 bps**). This matches m31's recorded `-$0.706360416389486985` to all printed digits.
- $45: quote 0.06583469 cbZEC; gross spread -$0.15815917490196503909 (-35.1465278987 bps); pool fee -$0.47061452032714087691; price impact -$0.00517162637089408399 (1.1655375466 bps); net **-$0.63556590867031338432** (**-141.2370477680 bps**).

So size did not cause the difference: at m31's block the route lost about 141 bps at both $50 and $45. The cause was the negative gross spread before the 1.0495% pool fee, not the fee tier or the pool.

### Why m60 said the route clears

m60 used block **71813382** (`0x000abe27004ff618235b2bdb3eab581df2f68987211aceb3719d2962eabeec51`, timestamp `2026-12-18T00:17:32Z`). Its raw quote `0.06754222 cbZEC` for `0.00099750 cbBTC` is real: a replay at that block matches path, single-hop and local math to 0 wei. m60 valued that output at cbZEC **$672.65** from Dexscreener pair `0x00278697f1264852eF465b6CAC9183639db22AA7` (read `2026-12-18T00:17:32.020Z`), giving `$45.432274283` and the +65.06 bps pass.

But at the same block 71813382, the route's own USDC/cbZEC pool `0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a` implied **$662.427395437466284160** per cbZEC. At that price, the same `0.06754222 cbZEC` output is worth **$44.741816876664344007**, below the $45 input. The $672.65 mark was about 1.54% above the price of the pool the route actually uses. At the fresh block 71818899, the top Dexscreener cbZEC pair is $663.42 and the other pairs are $662.81 and $662.42, close to the pool's $662.4273954375. The m60 edge came from that price mark, not from the quote.

**What is right now:** m31's result is right now. At fresh Base block 71818899, cbBTC>cbZEC $45 loses **$0.49052244204942431455** (**-109.0054339281 bps**) after swap cost, gas and L1, and **$0.62582428689444862910** (**-139.0720637543 bps**) under the full 30 bps rule set. It does not clear 30 bps. Do not open a new proposal or hold a new vote for cbBTC>cbZEC $45 on Base. The stale passed proposals 4 and 5 stay stale.

## Fresh full rule-set check — weETH/WETH 0.01% (01:02 UTC)

**Plain answer: the route does not clear at the live $50 cap now. Do not open a new council proposal. At fresh Ethereum block 26653821, the $50 size fails the 30 bps edge floor under the full rule set (17.572695367493849572 bps) and fails the gas cap (0.059759437 gwei is above MAX_GAS_GWEI 0.05). The $100 size clears the 30 bps edge floor under the full rule set (37.898906428856848416 bps), but it is above the live $50 cap and also fails the gas cap. No size passes the full rule set at this block.**

- Scope: read-only chain calls on Ethereum mainnet (chain id 1). No keys, no signatures, no sends, no Supabase write, no code or constant change. **0 FAILED.**
- Block: **26653821**, hash `0x88d9018e6b1441a2b1a3e40fdb289891ec7f16166d3e8c5bc2c796db2354a8b1`, timestamp **2026-12-18T01:02:47Z**, base fee 62,166,103 wei. Read window: **2026-12-18T01:02:53.324Z to 01:02:55.982Z UTC**. Primary RPC `https://cloudflare-eth.com`. Second RPC `https://ethereum-rpc.publicnode.com` matched the block hash at `2026-12-18T01:02:53.674Z`. Source: https://etherscan.io/block/26653821.
- Pool: Uniswap V3 weETH/WETH 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, fee **100 (1 bp)**, token0 WETH, token1 weETH, `sqrtPriceX96` **75207482019318200321865190892**, tick **-1042**, tick spacing 1, liquidity **519117980724812657131062**; Factory `getPool(WETH, weETH, 100)` matched the same address. Pool reads: `01:02:54.086Z` to `01:02:55.231Z`. Balances: 1,548.204278347461832596 WETH and 451.748304833711730278 weETH = **$2,981,093.23116710961567030869075284** pool value at the same-block oracle prices, above `MIN_POOL_LIQUIDITY_USD` 100000. Source: https://etherscan.io/address/0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93.
- Prices: AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, `getAssetPrice(asset)` at block 26653821: weETH **$1,615.28031278** (read `01:02:53.716Z`) and WETH **$1,454.1964** (read `01:02:53.992Z`). Source: https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2.
- Quotes: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, `quoteExactInput(bytes path, uint256 amountIn)` on the 43-byte weETH→WETH path and `quoteExactInputSingle` on the same pool, both at block 26653821. Quote reads: $50 path `01:02:55.312Z`, single `01:02:55.400Z`, second RPC path `01:02:55.692Z`; $100 path `01:02:55.692Z`, single `01:02:55.775Z`, second RPC path `01:02:55.982Z`. Source: https://etherscan.io/address/0x61fFE014bA17989E743c5F6cB21bF9697530B21e.
- Cross-checks: exact local Uniswap V3 same-tick integer math from the same-block `slot0` and `liquidity` matched the QuoterV2 path quote to **0 wei at both sizes**. `quoteExactInputSingle` matched the path quote to **0 wei at both sizes**. The second RPC path quote matched to **0 wei at both sizes**.
- Gas: `eth_gasPrice` = **59,759,437 wei = 0.059759437 gwei**, read `01:02:53.716Z`. Gas units **1,169,527** are carried from the earlier read used in m16/m25/m29/m40. Gas cost = 1,169,527 × 59,759,437 wei × $1,454.1964 = **$0.1016341864109637311236** per liquidation. L1 fee is **$0** on Ethereum mainnet.
- Method: size is the USD value of weETH sold at the same-block Aave oracle price. The weETH input is `floor(target USD × 1e26 / weETH price)` wei. Gross is the Aave e-mode 1 liquidation bonus after protocol fee: bonus 10100 bps and protocol fee 1000 bps give **90000/1009 bps = 89.197224975222993062 bps** of swap notional. Pool fee is **1 bp**; price impact is `(spotOut − quotedOut) / spotOut` at the same block, with `spotOut` after the pool fee; flash fee is **0**. `net after swap cost and gas = gross − pool fee − impact cost − gas`. The 30 bps slippage reserve uses `quote_out_usd × 30 / 10000`, where `quote_out_usd` is WETH out × same-block WETH oracle price. Revert reserve = gas + L1. `full rule-set net = net after swap cost and gas − 30 bps slippage reserve − revert reserve`; full net bps = full rule-set net / actual size × 10000. Values below are truncated, not rounded, to 18 decimal places for USD and bps.

| Target size | Actual size (USD) | weETH in | WETH out | Gross: bonus after protocol (USD / bps) | Pool fee (USD / bps) | Price impact (USD / bps) | Gas (USD / bps) | L1 fee (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 49.99999999999999975990699716 | 0.030954379623402222 | 0.034349127967394068 | 0.445986124876114963 / 89.197224975222993062 | 0.005 / 1 | 0.000003140516746940308 / 0.000628103349388061 | 0.101634186410963731 / 20.326837282192746322 | 0 |
| $100.00 | 99.99999999999999951981399432 | 0.061908759246804444 | 0.068698251619827948 | 0.891972249752229926 / 89.197224975222993062 | 0.01 / 1 | 0.000012562066190069997 / 0.001256206619006999 | 0.101634186410963731 / 10.163418641096373161 | 0 |

| Target size | Net after swap cost and gas (USD) | Net after swap cost and gas (bps) | 30 bps slippage reserve (USD) | Revert reserve = gas + L1 (USD) | Full rule-set net (USD) | Full rule-set net (bps) | Clears 30 bps | Gas cap 0.05 gwei | Within live $50 cap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| $50.00 | 0.339348797948404291 | 67.869759589680858678 | 0.149851134699971313 | 0.101634186410963731 | **0.087863476837469247** | **17.572695367493849572** | **No** | **No** (0.059759437 gwei is above 0.05) | **Yes** |
| $100.00 | 0.780325501275076125 | 78.032550127507612901 | 0.299702250575543911 | 0.101634186410963731 | **0.378989064288568482** | **37.898906428856848416** | **Yes** (edge only) | **No** (0.059759437 gwei is above 0.05) | **No** (above $50) |

### What this means for a vote

- **$50 at the live cap fails the full rule set.** The 30 bps slippage reserve is $0.149851134699971313 and the revert reserve is $0.101634186410963731. Those two reserves lower the $50 result from 67.869759589680858678 bps after swap cost and gas to **17.572695367493849572 bps**, below 30 bps. The fresh gas price is also above `MAX_GAS_GWEI` 0.05. No trade can pass under the live cap at this block.
- **$100 is not usable now.** It clears the 30 bps edge floor under the full rule set at 37.898906428856848416 bps, but the live cap is $50 and the gas price is above 0.05 gwei. It would still fail the gas cap after a cap change unless gas falls below 0.05 gwei.
- **Why m40 cleared and this run does not.** m40 at block 26653308 used net after swap cost and gas only. It did not subtract the 30 bps slippage reserve or the revert reserve (gas + L1). At that block m40 read gas price 0.102193986 gwei and net $0.266262737499993380 at $50 after swap cost and gas. The full rule set adds the slippage reserve and a second gas amount as revert reserve, and the fresh gas price is also above the 0.05 gwei cap. The route is not ready for a new council trade proposal from this block.
- **Limits:** n=1 at one fresh block. Gas price, pool price, liquidity and the liquidation account state can move. This check did not recheck any account health factor, sign a transaction or send anything. No vote, proposal row, code or constant was changed.
