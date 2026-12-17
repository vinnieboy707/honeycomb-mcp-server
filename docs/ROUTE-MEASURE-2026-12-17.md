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
