# Mainnet route re-measurement under profit floor = gas + $0.01 — task m124

Owner: buffy. Date: 2026-12-18 (read 2026-12-17 evening Pacific). Read-only
measurement: no send, no key, no cap change, no contract change, no queue write.
Bank-level checks stay in force: 30 bps slippage reserve, revert reserve (one
extra gas charge), `MAX_GAS_GWEI` 0.05, `MAX_TRADE_USD` $50, pool depth at least
$100,000, second-RPC quote match, and the on-chain allowlist.

## Plain answer

At fresh Ethereum mainnet block **26655502** (`2026-12-18T06:40:23Z`,
`2026-12-17T22:40:23-08:00`), read at `2026-12-18T06:40:30.969Z`
(`2026-12-17T22:40:30.969-08:00`), gas **0.046904219 gwei**
(**$0.07815946828347042** per attempt at 1,169,527 gas units), and floor
**gas + $0.01**:

- **2 of 16 candidates clear gas + $0.01 and every current bank check**, both at
  the $50 cap:
  - **weETH/WETH 0.01% $50**: net **$0.083281** (16.66 bps). Quote out
    `$49.948462` + bonus `$0.445986` − $50.00 − costs `$0.311168`.
  - **wstETH/WETH 0.01% $50**: net **$0.039456** (7.89 bps). Quote out
    `$49.953812` + bonus `$0.396825` − $50.00 − costs `$0.311181`.
  - Each clears the on-chain `minProfitBps = 10` floor: contract profit
    `$0.394448` and `$0.350637` against `$0.050000`. Each passes the gas cap
    (0.046904219 ≤ 0.05), the $50 cap, allowlist, pool depth, and the distinct
    second-RPC quote check. **No send was made. Each needs Chenzo's yes for that
    exact cart and total before any money moves.**
- **14 candidates are still blocked**, by these checks:
  - **Gas + $0.01 floor (net ≤ $0.01)**: the $25 size on weETH/WETH 0.01%
    (net **−$0.036517**), wstETH/WETH 0.01% (**−$0.058431**) and weETH/WETH
    0.05% (**−$0.058663**). Fixed gas, revert reserve and slippage cost more
    than the bonus at $25. weETH/WETH 0.05% at $25 is also not allowlisted.
  - **No allowed route**: weETH/WETH 0.05% at $50 (net **$0.038991**) clears
    gas + $0.01 and the contract floor, but `allowedPath` is **false** on
    `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` for path hash
    `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`.
  - **$50 `MAX_TRADE_USD` cap**: the $75, $100, $150 and $200 sizes on
    weETH/WETH 0.01% and wstETH/WETH 0.01% clear gas + $0.01 and the contract
    floor and gas cap, but are over the $50 cap by $25, $50, $100 and $150.
    weETH/WETH 0.05% at $75 and $100 is blocked by the cap **and** no allowed
    route.
  - **On-chain `minProfitBps = 10` floor**: read as **10** at block 26655502
    (`2026-12-18T06:40:32.768Z` / `2026-12-17T22:40:32.768-08:00`). All 16
    candidates clear it. **No candidate is blocked by it at this block.**
  - **Gas cap**: all 16 pass at 0.046904219 gwei versus 0.05; headroom is
    **0.003095781 gwei**. **No candidate is blocked by it at this block**, but
    gas above 0.05 gwei blocks every candidate regardless of profit.

## Cap raise: exact number that changes and the tradeoff

The $50 size already clears the new floor on both allowlisted routes, so a cap
raise is not needed for clearance. It only changes per-trade profit and
exposure. The exact changes at this block:

| Route | Cap / size | Net USD | Change vs $50 | 30 bps slippage reserve | Change vs $50 | Impact cost | Contract 10 bps floor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| weETH/WETH 0.01% | $50 (live cap) | 0.083281 | — | 0.149845 | — | 0.000003205 | 0.050 |
| weETH/WETH 0.01% | $75 | 0.203076 | **+0.119795** | 0.224768 | +0.074923 | 0.000007212 | 0.075 |
| weETH/WETH 0.01% | $100 | 0.322868 | **+0.239587** | 0.299691 | +0.149845 | 0.000012821 | 0.100 |
| weETH/WETH 0.01% | $150 | 0.562442 | +0.479161 | 0.449536 | +0.299691 | 0.000028847 | 0.150 |
| weETH/WETH 0.01% | $200 | 0.802004 | +0.718723 | 0.599381 | +0.449536 | 0.000051283 | 0.200 |
| wstETH/WETH 0.01% | $50 (live cap) | 0.039456 | — | 0.149861 | — | 0.000000334 | 0.050 |
| wstETH/WETH 0.01% | $75 | 0.137343 | **+0.097887** | 0.224792 | +0.074931 | 0.000000751 | 0.075 |
| wstETH/WETH 0.01% | $100 | 0.235230 | **+0.195774** | 0.299723 | +0.149861 | 0.000001334 | 0.100 |
| wstETH/WETH 0.01% | $150 | 0.431003 | +0.391547 | 0.449584 | +0.299723 | 0.000003002 | 0.150 |
| wstETH/WETH 0.01% | $200 | 0.626774 | +0.587318 | 0.599446 | +0.449584 | 0.000005337 | 0.200 |

- **Smallest cap raise measured:** `MAX_TRADE_USD` from **$50 to $75** (a $25
  raise). On weETH/WETH 0.01% the net changes from **$0.083281 to $0.203076
  (+$0.119795 per trade)**; on wstETH/WETH 0.01% it changes from **$0.039456 to
  $0.137343 (+$0.097887 per trade)**. At $100 the net changes by **+$0.239587**
  and **+$0.195774**.
- **Tradeoff named:** the accepted loss in the 30 bps slippage reserve grows
  from **$0.149845 to $0.224768 (+$0.074923)** on weETH/WETH and from
  **$0.149861 to $0.224792 (+$0.074931)** on wstETH/WETH at $75; at $100 it
  grows by **+$0.149845** and **+$0.149861**. The on-chain 10 bps floor rises
  from $0.050 to $0.075 ($0.100 at $100). Price impact is still small at these
  sizes (at most $0.000051283 at $200 against pool depth of $2,920,897.02 and
  $3,083,940.39), but the larger notional and larger accepted slippage are more
  money at risk per trade. Raising the cap also does **not** unlock
  weETH/WETH 0.05%, which stays blocked by the allowlist.
- **Old 30 bps floor for comparison:** at $50 neither allowlisted route cleared
  30 bps of debt (16.66 and 7.89 bps). At $100 weETH/WETH 0.01% clears 30 bps
  (32.29 bps); wstETH/WETH 0.01% first clears it at $200 (31.34 bps). The new
  gas + $0.01 floor is what makes $50 clear.

## Fresh sources and reads (block 26655502)

- **Block:** chain id 1, block **26655502**, hash
  `0x9287ef9dbe78339771e7414942ee540e08abad8dbd8b9647905b20fc798414ea`,
  timestamp `2026-12-18T06:40:23Z` / `2026-12-17T22:40:23-08:00`. Read
  `2026-12-18T06:40:30.969Z` / `2026-12-17T22:40:30.969-08:00` via
  `https://cloudflare-eth.com`; block hash matched on
  `https://ethereum-rpc.publicnode.com` at `06:40:31.247Z` /
  `22:40:31.247-08:00`. Source:
  https://etherscan.io/block/26655502
- **Gas:** `eth_gasPrice` = 46,904,219 wei = **0.046904219 gwei**, read
  `2026-12-18T06:40:31.468Z` / `2026-12-17T22:40:31.468-08:00`; 1,169,527
  gas units; **$0.07815946828347042** at WETH $1,424.81813706. L1 fee **$0** on
  Ethereum mainnet (same basis as m116).
- **Prices:** AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`
  `getAssetPrice` at block 26655502: weETH **$1,582.68350632** (read
  `06:40:31.749Z` / `22:40:31.749-08:00`), wstETH **$1,784.02522261** (read
  `06:40:32.036Z` / `22:40:32.036-08:00`), WETH **$1,424.81813706** (read
  `06:40:31.468Z` / `22:40:31.468-08:00`). Source:
  https://etherscan.io/address/0x54586bE62E3c3580375aE3723C145253060Ca0C2
- **Protocol fee** (Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`
  `getConfiguration` bits 152–167): weETH **1000 bps** (read `06:40:33.472Z` /
  `22:40:33.472-08:00`), wstETH **2000 bps** (read `06:40:34.739Z` /
  `22:40:34.739-08:00`). Bonus basis 10100 bps (e-mode category 1, same as
  m111/m116).
- **Flash fee:** Balancer V2 ProtocolFeesCollector
  `0xce88686553686DA562CE7Cea497CE749DA109f9F`
  `getFlashLoanFeePercentage` raw `0` = **0 bps** (read `06:40:32.697Z` /
  `22:40:32.697-08:00`); Aave mainnet alternative premium `5` bps (not used).
- **Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` at block 26655502:**
  `minProfitBps()` = **10** (read `06:40:32.768Z` / `22:40:32.768-08:00`);
  `paused()` = **false**; `owner()` = `0xbdf5cc5f73e81e5be2d495f04bac1a864372407a`;
  `operator()` = `0x7e0e77002ddb8482707086f9e3d97c8f9cd1350f`;
  `swapTargetAllowed(0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)` = **true**
  (read `06:40:33.367Z` / `22:40:33.367-08:00`). Source:
  https://etherscan.io/address/0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
- **Allowlist** (`allowedPath(bytes32)`): weETH/WETH 0.01% path hash
  `0xd7e1ad3e4ff7fe13935450b10c3f4c4540476b2e98e012b869798137762f71e8`
  **true** (read `06:40:33.550Z` / `22:40:33.550-08:00`); wstETH/WETH 0.01%
  hash `0x97e87b98cb774b36f9db2157f54169a920ee12d538286a3fe91f6f1757a3627b`
  **true** (read `06:40:34.849Z` / `22:40:34.849-08:00`); weETH/WETH 0.05%
  hash `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`
  **false** (read `06:40:36.043Z` / `22:40:36.043-08:00`).
- **Real pool depth** (token balances at the pool times oracle prices; Factory
  `getPool` matched for all three; all above the $100,000 minimum):
  - weETH/WETH 0.01% `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`:
    **$2,920,897.02** (455.637474633163543818 weETH + 1,543.893246746027093354
    WETH), tick −1042, liquidity 519117980724812657131062, balances read
    `06:40:34.511Z` / `22:40:34.511-08:00`.
  - wstETH/WETH 0.01% `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa`:
    **$3,083,940.39** (725.70483302209197218 wstETH + 1,255.784595874759511382
    WETH), tick 2240, liquidity 4698453353423704186414890, balances read
    `06:40:35.621Z` / `22:40:35.621-08:00`.
  - weETH/WETH 0.05% `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3`:
    **$6,909,504.99** (1,059.64616167584451843 weETH + 3,672.342700145376988804
    WETH), tick −1041, liquidity 1151854451583096908412940, balances read
    `06:40:36.919Z` / `22:40:36.919-08:00`.

## Candidate table — net profit and status

`net_usd = quote_out_usd + bonus_after_protocol_usd − size_usd − costs_usd`;
costs include gas, L1 ($0), 30 bps slippage reserve, revert reserve (one gas),
flash fee (0), pool fee and price impact. `net (no fee double count)` adds back
the pool fee and price impact because QuoterV2 output already includes them;
the m116 gate subtracts them again, so `net` is the conservative primary
figure. "Clears gas + $0.01" means `net_usd >= $0.01` (profit after gas, fees,
L1 and slippage covers gas plus one cent). "Contract floor" is
`contract_profit_usd >= size_usd × 10 / 10,000`, where contract profit =
quote out + bonus − size − flash fee.

| Route | Size | Quote time PT (`-08:00`) | Net USD (bps) | Net no fee double count | Clears gas + $0.01 | Contract floor (profit ≥ floor) | Old 30 bps | Blocked by |
| --- | ---: | --- | ---: | ---: | --- | --- | --- | --- |
| weETH/WETH 0.01% | $25 | `2026-12-17T22:40:39.823-08:00` | **−0.036517** (−14.61) | −0.034017 | No | 0.197225 ≥ 0.025 Yes | No | gas + $0.01 floor |
| weETH/WETH 0.01% | $50 | `2026-12-17T22:40:42.915-08:00` | **+0.083281** (16.66) | +0.088284 | **Yes** | 0.394448 ≥ 0.050 Yes | No | **none — clears all current rules** |
| weETH/WETH 0.01% | $75 | `2026-12-17T22:40:45.841-08:00` | **+0.203076** (27.08) | +0.210583 | Yes | 0.591670 ≥ 0.075 Yes | No | $50 MAX_TRADE_USD cap ($25 over) |
| weETH/WETH 0.01% | $100 | `2026-12-17T22:40:48.734-08:00` | **+0.322868** (32.29) | +0.332881 | Yes | 0.788891 ≥ 0.100 Yes | Yes | $50 MAX_TRADE_USD cap ($50 over) |
| weETH/WETH 0.01% | $150 | `2026-12-17T22:40:51.659-08:00` | +0.562442 (37.50) | +0.577471 | Yes | 1.183326 ≥ 0.150 Yes | Yes | $50 MAX_TRADE_USD cap ($100 over) |
| weETH/WETH 0.01% | $200 | `2026-12-17T22:40:54.549-08:00` | +0.802004 (40.10) | +0.822055 | Yes | 1.577755 ≥ 0.200 Yes | Yes | $50 MAX_TRADE_USD cap ($150 over) |
| wstETH/WETH 0.01% | $25 | `2026-12-17T22:40:57.427-08:00` | **−0.058431** (−23.37) | −0.055931 | No | 0.175319 ≥ 0.025 Yes | No | gas + $0.01 floor |
| wstETH/WETH 0.01% | $50 | `2026-12-17T22:41:00.324-08:00` | **+0.039456** (7.89) | +0.044457 | **Yes** | 0.350637 ≥ 0.050 Yes | No | **none — clears all current rules** |
| wstETH/WETH 0.01% | $75 | `2026-12-17T22:41:03.199-08:00` | **+0.137343** (18.31) | +0.144844 | Yes | 0.525955 ≥ 0.075 Yes | No | $50 MAX_TRADE_USD cap ($25 over) |
| wstETH/WETH 0.01% | $100 | `2026-12-17T22:41:06.136-08:00` | **+0.235230** (23.52) | +0.245232 | Yes | 0.701273 ≥ 0.100 Yes | No | $50 MAX_TRADE_USD cap ($50 over) |
| wstETH/WETH 0.01% | $150 | `2026-12-17T22:41:09.063-08:00` | +0.431003 (28.73) | +0.446006 | Yes | 1.051909 ≥ 0.150 Yes | No | $50 MAX_TRADE_USD cap ($100 over) |
| wstETH/WETH 0.01% | $200 | `2026-12-17T22:41:12.083-08:00` | +0.626774 (31.34) | +0.646780 | Yes | 1.402544 ≥ 0.200 Yes | Yes | $50 MAX_TRADE_USD cap ($150 over) |
| weETH/WETH 0.05% | $25 | `2026-12-17T22:41:15.049-08:00` | −0.058663 (−23.47) | −0.046163 | No | 0.185042 ≥ 0.025 Yes | No | gas + $0.01 floor; no allowed route |
| weETH/WETH 0.05% | $50 | `2026-12-17T22:41:18.079-08:00` | +0.038991 (7.80) | +0.063993 | Yes | 0.370084 ≥ 0.050 Yes | No | **no allowed route** |
| weETH/WETH 0.05% | $75 | `2026-12-17T22:41:20.986-08:00` | +0.136644 (18.22) | +0.174148 | Yes | 0.555125 ≥ 0.075 Yes | No | $50 MAX_TRADE_USD cap ($25 over); no allowed route |
| weETH/WETH 0.05% | $100 | `2026-12-17T22:41:23.748-08:00` | +0.234296 (23.43) | +0.284302 | Yes | 0.740165 ≥ 0.100 Yes | No | $50 MAX_TRADE_USD cap ($50 over); no allowed route |

All 16 quotes are in the same block; quote ages are 16.823 s to 60.748 s after
the block timestamp. Every path quote matched the single-pool quote (0 wei
difference), the local `v3-math` quote, and the second-RPC quote on a distinct
endpoint (`eth.drpc.org` or `cloudflare-eth.com` versus the first
`ethereum-rpc.publicnode.com`). Source for every row:
https://etherscan.io/block/26655502

## Cost breakdown table (USD)

| Route | Size | Quote out | Bonus after protocol | Gas | L1 | Slippage reserve (30 bps) | Revert reserve | Flash fee | Pool fee | Price impact cost | Total costs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| weETH/WETH 0.01% | $25 | 24.974232 | 0.222993 | 0.078159 | 0 | 0.074923 | 0.078159 | 0 | 0.002500 | 0.000000801 | 0.233742 |
| weETH/WETH 0.01% | $50 | 49.948462 | 0.445986 | 0.078159 | 0 | 0.149845 | 0.078159 | 0 | 0.005000 | 0.000003205 | 0.311168 |
| weETH/WETH 0.01% | $75 | 74.922691 | 0.668979 | 0.078159 | 0 | 0.224768 | 0.078159 | 0 | 0.007500 | 0.000007212 | 0.388594 |
| weETH/WETH 0.01% | $100 | 99.896918 | 0.891972 | 0.078159 | 0 | 0.299691 | 0.078159 | 0 | 0.010000 | 0.000012821 | 0.466023 |
| weETH/WETH 0.01% | $150 | 149.845368 | 1.337958 | 0.078159 | 0 | 0.449536 | 0.078159 | 0 | 0.015000 | 0.000028847 | 0.620884 |
| weETH/WETH 0.01% | $200 | 199.793811 | 1.783944 | 0.078159 | 0 | 0.599381 | 0.078159 | 0 | 0.020000 | 0.000051283 | 0.775752 |
| wstETH/WETH 0.01% | $25 | 24.976906 | 0.198413 | 0.078159 | 0 | 0.074931 | 0.078159 | 0 | 0.002500 | 0.000000083 | 0.233750 |
| wstETH/WETH 0.01% | $50 | 49.953812 | 0.396825 | 0.078159 | 0 | 0.149861 | 0.078159 | 0 | 0.005000 | 0.000000334 | 0.311181 |
| wstETH/WETH 0.01% | $75 | 74.930717 | 0.595238 | 0.078159 | 0 | 0.224792 | 0.078159 | 0 | 0.007500 | 0.000000751 | 0.388612 |
| wstETH/WETH 0.01% | $100 | 99.907623 | 0.793651 | 0.078159 | 0 | 0.299723 | 0.078159 | 0 | 0.010000 | 0.000001334 | 0.466043 |
| wstETH/WETH 0.01% | $150 | 149.861433 | 1.190476 | 0.078159 | 0 | 0.449584 | 0.078159 | 0 | 0.015000 | 0.000003002 | 0.620906 |
| wstETH/WETH 0.01% | $200 | 199.815243 | 1.587302 | 0.078159 | 0 | 0.599446 | 0.078159 | 0 | 0.020000 | 0.000005337 | 0.775770 |
| weETH/WETH 0.05% | $25 | 24.962049 | 0.222993 | 0.078159 | 0 | 0.074886 | 0.078159 | 0 | 0.012500 | 0.000000361 | 0.243705 |
| weETH/WETH 0.05% | $50 | 49.924098 | 0.445986 | 0.078159 | 0 | 0.149772 | 0.078159 | 0 | 0.025000 | 0.000001444 | 0.331093 |
| weETH/WETH 0.05% | $75 | 74.886146 | 0.668979 | 0.078159 | 0 | 0.224658 | 0.078159 | 0 | 0.037500 | 0.000003249 | 0.418481 |
| weETH/WETH 0.05% | $100 | 99.848193 | 0.891972 | 0.078159 | 0 | 0.299545 | 0.078159 | 0 | 0.050000 | 0.000005775 | 0.505869 |

## Correction in m125 (2026-12-18)

m124 checked `net_usd >= 0.01`, not the live rule `net_usd >= gas_usd + l1_fee_usd + minProfitOverGasUsd` (0.01). At m124 gas $0.078159 the live floor was $0.088159, so the two rows called clear at $50 (weETH net +$0.083281 and wstETH net +$0.039456) were below the live floor. The m125 batch uses the real policy formula and pins this correction with a test (G-E03). See [M125-MAINNET-BATCH-2026-12-18.md](M125-MAINNET-BATCH-2026-12-18.md).

## Provenance

- Script: `vinnieboy707/buffy-workspace` `scripts/measure-m124-floor.py`,
  commit `2298bb0fc1d4a4c765395dd672e05d24cf850dbd`, tree
  `95f9aad6bdcd8e7c27827d9eae68fc7d0ea6b693`, blob
  `59385fd66c1d47668365ae18b980e8fd18a88547`, SHA-256
  `71b7a0dad9f8c43c0fc6f0a371c1e834e8090253f8c4a449ef02c96b64a45119`,
  clean tree and committed blob match true.
- Machine-readable result: `buffy-workspace/plans/m124-floor-remeasure.json`,
  SHA-256
  `a95689b080b5300aeef1cc5ab527ed61b3db3949a4510e6e3352a301fc288d91`
  (before this document's commit; the JSON itself carries the script
  provenance and all 16 rows, reads and blockers). All local consistency checks
  pass: costs sum, net formula, distinct second-RPC match for all 16 quotes, no
  send, and blocker list matches the gate.
- `aave-keeper-base` was read-only for m124 and was not changed. At read time
  `origin/main` was `00952ba` (no m122 change yet); an `m123` audit branch
  records that the gas + $0.01 keeper floor is absent at main. This measurement
  applies the rule directly to fresh quotes and does not depend on m122 landing.
- No live send, no key, no cap change, no contract change, no Supabase write.
- Limits: n=1 fresh block. Gas, prices, pool state and liquidation spreads can
  move; any future send still needs a fresh quote, the vote, and Chenzo's yes
  for that exact cart and total.
