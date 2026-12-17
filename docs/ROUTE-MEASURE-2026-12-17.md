# Route measurement — 2026-12-17

**No route clears the 30 bps floor.** The only route that `scripts/quoter-preflight.mjs` supports, Base `cbBTC>cbZEC` at $50.00, returned **REFUSE** with **-67.7 bps** net edge. No vote is proposed from this run. A route that clears the floor would still need a majority vote of voting cells, main VP oversight, and a fresh quote inside the 15-minute vote window before any send.

- Tool: `relay-worker/scripts/quoter-preflight.mjs` at commit `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c`.
- Rule set from `relay-worker/contract.json`: `MIN_EDGE_BPS` 30, `MAX_TRADE_USD` $50, `SLIPPAGE_BPS` 30, `MAX_GAS_GWEI` 0.05.
- Sample: **n=1 per route**. Window: **2026-12-17T15:03:03.000Z to 2026-12-17T15:03:03.586Z UTC** (one Base block at 15:03:03.000Z; price reads at 15:03:03.586Z).
- Scope: read-only. No keys, no signatures, no sends, no money moved.
- Tool limit: the script quotes one route only, Base `cbBTC>cbZEC`. `pathHex()` is hardcoded to cbBTC -> USDC -> cbZEC. The script has no route argument, no Arbitrum RPC, no Arbitrum router, and no Arbitrum token map. Unsupported routes are marked **FAILED**, not zero.
- Definitions: `Net gap` is the net value after gas, L1, slippage and revert reserve, minus notional. `Net edge (bps)` is the tool's `edgeBps`. Pool fees are inside the router quote.

## Results

| Route | Notional | Quoted out | Price impact | Pool fee | Network fee | Net gap | Net edge (bps) | Clears 30 bps | Block | Source URL | Read time (UTC) | Result / reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Base `cbBTC>cbZEC` | $50.00 | 0.07366232 cbZEC ($49.82) | FAILED — tool does not print price impact | $0.52 (0.05% + 1.00%, inside router quote) | $0.00 (gas 0.015702932 gwei = $0.00; L1 $0.00; tool prints cents) | -$0.34 (net value $49.66 minus $50.00) | -67.7 bps | No (-67.7 < 30) | 71647040 | https://basescan.org/block/71647040 | 2026-12-17T15:03:03Z | REFUSE (exit 1) |
| Base `cbBTC>WETH` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: route not supported by `quoter-preflight.mjs` (only quotes Base `cbBTC>cbZEC`; no route argument) |
| Base `WETH>cbBTC` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: route not supported by `quoter-preflight.mjs` (only quotes Base `cbBTC>cbZEC`; no route argument) |
| Base `WETH>USDC` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: route not supported by `quoter-preflight.mjs` (only quotes Base `cbBTC>cbZEC`; no route argument) |
| Base `cbBTC>USDC` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: route not supported by `quoter-preflight.mjs` (only quotes Base `cbBTC>cbZEC`; no route argument) |
| Top-3 supported #2 | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: tool supports only one pair (Base `cbBTC>cbZEC`); no second supported pair exists |
| Top-3 supported #3 | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: tool supports only one pair (Base `cbBTC>cbZEC`); no third supported pair exists |
| Arbitrum `WETH>USDC` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: tool has no Arbitrum support (Base RPC and Base QuoterV2 only) |
| Arbitrum `WETH>WBTC` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: tool has no Arbitrum support (Base RPC and Base QuoterV2 only) |
| Arbitrum `ARB>WETH` | $50.00 | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED — no measurement | FAILED | https://github.com/vinnieboy707/honeycomb-mcp-server/blob/2f8e6faa4dd6add1d13823e9d9bf129843e2e56c/relay-worker/scripts/quoter-preflight.mjs | 2026-12-17T15:03:03Z | FAILED: tool has no Arbitrum support (Base RPC and Base QuoterV2 only) |

## The measured row in full

Command: `node scripts/quoter-preflight.mjs 50` from `relay-worker/`, run at 2026-12-17T15:03:03Z UTC. Exit code: 1.

- Decision: `REFUSE cbBTC>cbZEC $50.00`
- Block: 71647040 at 2026-12-17T15:03:03.000Z
- Input: 0.00109069 cbBTC
- Quote: 0.07366232 cbZEC
- Quote value: $49.82
- Pool fees: $0.52 (0.05% + 1.00%, inside the router quote)
- Gas: 0.015702932 gwei = $0.00
- L1 cost: $0.00
- Slippage: 30 bps = $0.15
- Revert reserve: $0.00
- Net value: $49.66
- Net gap: -$0.34
- Net edge: -67.7 bps
- Floor: 30 bps. Clears floor: **No**.
- Price reads at 2026-12-17T15:03:03.586Z: cbBTC $45,842.53, cbZEC $676.32, ETH $1,487.04 (the tool reads WETH and labels it ETH).
- Reason: `net edge -67.7 bps is below MIN_EDGE_BPS 30`.

## Sources

- Preflight tool: `relay-worker/scripts/quoter-preflight.mjs` at commit `2f8e6faa4dd6add1d13823e9d9bf129843e2e56c`.
- Base RPC: `https://base-rpc.publicnode.com` (then `https://mainnet.base.org` as fallback).
- Quote call: Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` (`eth_call` at block 71647040); `https://basescan.org/address/0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`.
- Prices: Dexscreener token endpoints read at 2026-12-17T15:03:03.586Z:
  - `https://api.dexscreener.com/latest/dex/tokens/0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf` (cbBTC)
  - `https://api.dexscreener.com/latest/dex/tokens/0xB2000000000000000000008501b13360000cb2EC` (cbZEC)
  - `https://api.dexscreener.com/latest/dex/tokens/0x4200000000000000000000000000000000000006` (WETH, labeled ETH)
- Base block: `https://basescan.org/block/71647040`.

## Boundary

This measurement used the real preflight tool only. It read one Base block and public price sources. It did not sign, send, or move money. The other listed routes were not quoted because the tool does not support them. No number was invented or filled with zero.
