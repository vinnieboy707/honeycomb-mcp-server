// Read-only, no-key Quoter preflight for Base and Arbitrum routes.
//
// Default (unchanged legacy output):
//   node scripts/quoter-preflight.mjs [usd]
//
// All reviewed routes (one table row per route):
//   node scripts/quoter-preflight.mjs [usd] --all
//
// One reviewed route:
//   node scripts/quoter-preflight.mjs [usd] --route <route-id>
//
// It reads one block per route, asks the router quote at that block (fees inside
// the quote), reads the pools at the same block for price impact, subtracts gas,
// L1, slippage and a revert reserve, and checks four caps from contract.json.
// It prints PASS or REFUSE, or FAILED for a read error, or SKIPPED when a pool or
// setting has no documented source. No key, no signer, no send path.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ROUTE = "cbBTC>cbZEC";
export const DEFAULT_ROUTE_ID = "base:cbBTC>cbZEC";

// Every setting below was read from the named URL at the stated UTC time.
// Never invent a router, token, pool or fee tier. A route with an unconfirmed
// pool has pool: null and is reported as SKIPPED with the reason.
const READ = {
  uniswapBase: "2026-12-17T16:07:33Z",
  uniswapArbitrum: "2026-12-17T16:07:34Z",
  basePredeploys: "2026-12-17T16:09:03Z",
  circleUsdc: "2026-12-17T16:07:33Z",
  arbitrumUsdc: "2026-12-17T16:07:33Z",
  arbitrumChainInfo: "2026-12-17T16:08:40Z",
  coinbaseCbBtc: "2026-12-17T16:09:03Z",
  basescanCbZec: "2026-12-17T16:09:03Z",
  arbitrumDaoArb: "2026-12-17T16:09:03Z",
  basePoolRead: "2026-12-17T16:08:43Z",
  arbitrumPoolRead: "2026-12-17T16:08:43Z",
  baseLiquidityRead: "2026-12-17T16:03:41Z",
  arbitrumLiquidityRead: "2026-12-17T16:04:08Z",
};

const url = {
  uniswapBase: "https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments",
  uniswapArbitrum: "https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments",
  basePredeploys: "https://docs.base.org/base-chain/specs/protocol/execution/evm/predeploys",
  circleUsdc: "https://developers.circle.com/stablecoins/usdc-contract-addresses",
  arbitrumUsdc: "https://docs.arbitrum.io/arbitrum-bridge/usdc-arbitrum-one",
  arbitrumChainInfo: "https://docs.arbitrum.io/chain-info",
  coinbaseCbBtc: "https://www.coinbase.com/blog/coinbase-wrapped-btc-cbbtc-is-now-live",
  basescanCbZec: "https://basescan.org/token/0xB2000000000000000000008501b13360000cb2EC",
  arbitrumDaoArb: "https://docs.arbitrum.foundation/deployment-addresses",
  dexBase: "https://api.dexscreener.com/latest/dex/tokens/",
  dexArbitrum: "https://api.dexscreener.com/latest/dex/tokens/",
};

const poolSource = (explorer, pool, readAt) => ({ url: explorer + pool, readAt });
const liquiditySource = (chain, pool, readAt) => ({
  url: `https://dexscreener.com/${chain}/${pool}`,
  readAt,
});

export const CHAINS = {
  base: {
    chain: "base",
    name: "Base",
    dexChainId: "base",
    chainId: 8453,
    rpc: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"],
    explorerBlock: "https://basescan.org/block/",
    explorerAddress: "https://basescan.org/address/",
    quoter: "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a",
    quoterSource: { url: url.uniswapBase, readAt: READ.uniswapBase },
    factory: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD",
    factorySource: { url: url.uniswapBase, readAt: READ.uniswapBase },
    gasOracle: "0x420000000000000000000000000000000000000F",
    gasOracleSource: { url: url.basePredeploys, readAt: READ.basePredeploys },
    gasToken: "WETH",
    tokens: {
      cbBTC: {
        address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
        decimals: 8,
        source: { url: url.coinbaseCbBtc, readAt: READ.coinbaseCbBtc },
      },
      cbZEC: {
        address: "0xB2000000000000000000008501b13360000cb2EC",
        decimals: 8,
        source: { url: url.basescanCbZec, readAt: READ.basescanCbZec },
      },
      USDC: {
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        decimals: 6,
        source: { url: url.circleUsdc, readAt: READ.circleUsdc },
      },
      WETH: {
        address: "0x4200000000000000000000000000000000000006",
        decimals: 18,
        source: { url: url.basePredeploys, readAt: READ.basePredeploys },
      },
    },
  },
  arbitrum: {
    chain: "arbitrum",
    name: "Arbitrum",
    dexChainId: "arbitrum",
    chainId: 42161,
    rpc: ["https://arb1.arbitrum.io/rpc"],
    explorerBlock: "https://arbiscan.io/block/",
    explorerAddress: "https://arbiscan.io/address/",
    quoter: "0x61fFE014bA17989E743c5F6cB21bF9697530B21e",
    quoterSource: { url: url.uniswapArbitrum, readAt: READ.uniswapArbitrum },
    factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
    factorySource: { url: url.uniswapArbitrum, readAt: READ.uniswapArbitrum },
    // Arbitrum Nitro NodeInterface at 0xc8, RPC-only virtual contract.
    nodeInterface: "0x00000000000000000000000000000000000000C8",
    nodeInterfaceSource: {
      url: "https://docs.arbitrum.io/arbitrum-essentials/nodeinterface/reference",
      readAt: READ.uniswapArbitrum,
    },
    gasToken: "WETH",
    tokens: {
      WETH: {
        address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
        decimals: 18,
        source: { url: url.arbitrumChainInfo, readAt: READ.arbitrumChainInfo },
      },
      USDC: {
        address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        decimals: 6,
        source: { url: url.arbitrumUsdc, readAt: READ.arbitrumUsdc },
      },
      WBTC: {
        address: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f",
        decimals: 8,
        source: {
          url: url.dexArbitrum + "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f",
          readAt: READ.arbitrumLiquidityRead,
        },
      },
      ARB: {
        address: "0x912CE59144191C1204E64559FE8253a0e49E6548",
        decimals: 18,
        source: { url: url.arbitrumDaoArb, readAt: READ.arbitrumDaoArb },
      },
    },
  },
};

// Reviewed pool settings: chosen fee tier is the deepest Uniswap V3 pool for the
// pair in Dexscreener at the read time above, confirmed with the Uniswap V3
// factory getPool(pair, fee) and the pool fee() call at the chain read time.
export const ROUTES = {
  "base:cbBTC>cbZEC": {
    id: "base:cbBTC>cbZEC",
    chain: "base",
    pair: ROUTE,
    label: ROUTE,
    tableRoute: "Base cbBTC>cbZEC",
    legacy: true,
    tokenIn: "cbBTC",
    tokenOut: "cbZEC",
    hops: [
      {
        from: "cbBTC",
        to: "USDC",
        fee: 500,
        pool: "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
        source: poolSource(CHAINS.base.explorerAddress, "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef", READ.baseLiquidityRead),
      },
      {
        from: "USDC",
        to: "cbZEC",
        fee: 10000,
        pool: "0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a",
        source: poolSource(CHAINS.base.explorerAddress, "0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a", READ.baseLiquidityRead),
      },
    ],
  },
  "base:cbBTC>WETH": {
    id: "base:cbBTC>WETH",
    chain: "base",
    pair: "cbBTC>WETH",
    label: "Base cbBTC>WETH",
    tableRoute: "Base cbBTC>WETH",
    tokenIn: "cbBTC",
    tokenOut: "WETH",
    hops: [
      {
        from: "cbBTC",
        to: "WETH",
        fee: 500,
        pool: "0x7aea2e8a3843516afa07293a10ac8e49906dabd1",
        source: poolSource(CHAINS.base.explorerAddress, "0x7aea2e8a3843516afa07293a10ac8e49906dabd1", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0x7aea2e8a3843516afa07293a10ac8e49906dabd1", READ.baseLiquidityRead),
      },
    ],
  },
  "base:WETH>cbBTC": {
    id: "base:WETH>cbBTC",
    chain: "base",
    pair: "WETH>cbBTC",
    label: "Base WETH>cbBTC",
    tableRoute: "Base WETH>cbBTC",
    tokenIn: "WETH",
    tokenOut: "cbBTC",
    hops: [
      {
        from: "WETH",
        to: "cbBTC",
        fee: 500,
        pool: "0x7aea2e8a3843516afa07293a10ac8e49906dabd1",
        source: poolSource(CHAINS.base.explorerAddress, "0x7aea2e8a3843516afa07293a10ac8e49906dabd1", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0x7aea2e8a3843516afa07293a10ac8e49906dabd1", READ.baseLiquidityRead),
      },
    ],
  },
  "base:WETH>USDC": {
    id: "base:WETH>USDC",
    chain: "base",
    pair: "WETH>USDC",
    label: "Base WETH>USDC",
    tableRoute: "Base WETH>USDC",
    tokenIn: "WETH",
    tokenOut: "USDC",
    hops: [
      {
        from: "WETH",
        to: "USDC",
        fee: 3000,
        pool: "0x6c561b446416e1a00e8e93e221854d6ea4171372",
        source: poolSource(CHAINS.base.explorerAddress, "0x6c561b446416e1a00e8e93e221854d6ea4171372", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0x6c561b446416e1a00e8e93e221854d6ea4171372", READ.baseLiquidityRead),
      },
    ],
  },
  "base:cbBTC>USDC": {
    id: "base:cbBTC>USDC",
    chain: "base",
    pair: "cbBTC>USDC",
    label: "Base cbBTC>USDC",
    tableRoute: "Base cbBTC>USDC",
    tokenIn: "cbBTC",
    tokenOut: "USDC",
    hops: [
      {
        from: "cbBTC",
        to: "USDC",
        fee: 500,
        pool: "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
        source: poolSource(CHAINS.base.explorerAddress, "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef", READ.basePoolRead),
        liquiditySource: liquiditySource("base", "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef", READ.baseLiquidityRead),
      },
    ],
  },
  "arbitrum:WETH>USDC": {
    id: "arbitrum:WETH>USDC",
    chain: "arbitrum",
    pair: "WETH>USDC",
    label: "Arbitrum WETH>USDC",
    tableRoute: "Arbitrum WETH>USDC",
    tokenIn: "WETH",
    tokenOut: "USDC",
    hops: [
      {
        from: "WETH",
        to: "USDC",
        fee: 500,
        pool: "0xc6962004f452be9203591991d15f6b388e09e8d0",
        source: poolSource(CHAINS.arbitrum.explorerAddress, "0xc6962004f452be9203591991d15f6b388e09e8d0", READ.arbitrumPoolRead),
        liquiditySource: liquiditySource("arbitrum", "0xc6962004f452be9203591991d15f6b388e09e8d0", READ.arbitrumLiquidityRead),
      },
    ],
  },
  "arbitrum:WETH>WBTC": {
    id: "arbitrum:WETH>WBTC",
    chain: "arbitrum",
    pair: "WETH>WBTC",
    label: "Arbitrum WETH>WBTC",
    tableRoute: "Arbitrum WETH>WBTC",
    tokenIn: "WETH",
    tokenOut: "WBTC",
    hops: [
      {
        from: "WETH",
        to: "WBTC",
        fee: 500,
        pool: "0x2f5e87c9312fa29aed5c179e456625d79015299c",
        source: poolSource(CHAINS.arbitrum.explorerAddress, "0x2f5e87c9312fa29aed5c179e456625d79015299c", READ.arbitrumPoolRead),
        liquiditySource: liquiditySource("arbitrum", "0x2f5e87c9312fa29aed5c179e456625d79015299c", READ.arbitrumLiquidityRead),
      },
    ],
  },
  "arbitrum:ARB>WETH": {
    id: "arbitrum:ARB>WETH",
    chain: "arbitrum",
    pair: "ARB>WETH",
    label: "Arbitrum ARB>WETH",
    tableRoute: "Arbitrum ARB>WETH",
    tokenIn: "ARB",
    tokenOut: "WETH",
    hops: [
      {
        from: "ARB",
        to: "WETH",
        fee: 500,
        pool: "0xc6f780497a95e246eb9449f5e4770916dcd6396a",
        source: poolSource(CHAINS.arbitrum.explorerAddress, "0xc6f780497a95e246eb9449f5e4770916dcd6396a", READ.arbitrumPoolRead),
        liquiditySource: liquiditySource("arbitrum", "0xc6f780497a95e246eb9449f5e4770916dcd6396a", READ.arbitrumLiquidityRead),
      },
    ],
  },
};

export const ROUTE_IDS = [
  "base:cbBTC>cbZEC",
  "base:cbBTC>WETH",
  "base:WETH>cbBTC",
  "base:WETH>USDC",
  "base:cbBTC>USDC",
  "arbitrum:WETH>USDC",
  "arbitrum:WETH>WBTC",
  "arbitrum:ARB>WETH",
];

// Sum of the declared pool fee tiers in basis points. For a two-hop route this
// is 5 + 100 = 105 bps for 0.05% + 1.00%; the USD cost in the quote compounds
// the two legs slightly (104.95 effective bps at the attempted size).
export function routeFeeBps(route) {
  if (!route || !Array.isArray(route.hops) || route.hops.length === 0) return NaN;
  let bps = 0;
  for (const hop of route.hops) {
    if (!Number.isFinite(hop.fee) || hop.fee <= 0) return NaN;
    bps += hop.fee / 100;
  }
  return bps;
}

// One concrete guard per failed attempt from m100. A guard is reported with
// the attempt id and blocks when the fresh quote cannot pay its costs plus the
// floor, or when its specific fee or round-trip condition fails.
export const FAILED_ATTEMPT_GUARDS = {
  "arbitrum:WETH>USDC": {
    attemptId: "m100-a01", code: "G-A01",
    requirement: "record gross edge before costs; compare WETH>USDC fee tiers and multi-hop paths; refuse when gross edge cannot clear costs plus the 30 bps floor",
  },
  "arbitrum:WETH>WBTC": {
    attemptId: "m100-a02", code: "G-A02",
    requirement: "record gross edge before costs; compare direct WETH>WBTC with WETH>USDC>WBTC and WBTC fee tiers; drop routes below costs plus the 30 bps floor",
  },
  "arbitrum:ARB>WETH": {
    attemptId: "m100-a03", code: "G-A03",
    requirement: "record gross edge and pool fee; sweep ARB>WETH sizes; select only when gross edge clears costs plus the 30 bps floor",
  },
  "base:cbBTC>cbZEC": {
    attemptId: "m100-a05", code: "G-A05", combinedFeeFloorBps: 100,
    requirement: "store combined fee bps (5 + 100 = 105); flag combined fees at or above 100 bps unless gross edge exceeds the fee plus the 30 bps floor",
  },
  "base:cbBTC>WETH": {
    attemptId: "m100-a06", code: "G-A06",
    requirement: "store swap fee bps; compare 5 vs 30 bps cbBTC>WETH fee tiers; pick the cheaper tier only when net clears the 30 bps floor",
  },
  "base:WETH>cbBTC": {
    attemptId: "m100-a07", code: "G-A07", roundTrip: true,
    requirement: "quote WETH>cbBTC and the reverse on the same block; skip a round trip whose combined net is not above $0",
  },
  "base:WETH>USDC": {
    attemptId: "m100-a08", code: "G-A08", poolFeeFloorBps: 30,
    requirement: "store swap fee bps; check lower-fee WETH>USDC pools before the 30 bps pool; refuse when the best pool net is below the 30 bps floor",
  },
  "base:cbBTC>USDC": {
    attemptId: "m100-a09", code: "G-A09",
    requirement: "store swap fee bps; add a size sweep and a same-block re-quote; refuse when gross edge does not clear costs plus the 30 bps floor",
  },
};

// Guards added after m103 batch 2: all three Arbitrum attempts had a negative
// gross quote edge before costs. Each attempt keeps its own guard code.
export const BATCH2_GROSS_EDGE_GUARDS = {
  "arbitrum:WETH>USDC": {
    attemptId: "m103-b01", code: "G-B01",
    requirement: "refuse when gross edge is <= 0 bps before costs; batch 2 measured -2.6 bps gross",
  },
  "arbitrum:WETH>WBTC": {
    attemptId: "m103-b02", code: "G-B02",
    requirement: "refuse when gross edge is <= 0 bps before costs; batch 2 measured -1.6 bps gross",
  },
  "arbitrum:ARB>WETH": {
    attemptId: "m103-b03", code: "G-B03",
    requirement: "refuse when gross edge is <= 0 bps before costs; batch 2 measured -1.8 bps gross",
  },
};

export function roundTripNetUsd(forwardNetUsd, reverseNetUsd) {
  const a = Number(forwardNetUsd), b = Number(reverseNetUsd);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a + b;
}

export function loadCaps() {
  const c = JSON.parse(readFileSync(join(root, "contract.json"), "utf8"));
  const caps = {};
  for (const r of (c.trading && c.trading.caps) || []) caps[r.id] = r.value;
  for (const id of ["MAX_TRADE_USD", "MIN_EDGE_BPS", "SLIPPAGE_BPS", "MAX_GAS_GWEI"]) {
    if (typeof caps[id] !== "number") throw new Error("contract.json is missing trading cap " + id);
  }
  return caps;
}

const w = (v) => BigInt(v).toString(16).padStart(64, "0");
const pad = (h) => h.padEnd(Math.ceil(h.length / 64) * 64, "0");
const encQuote = (p, n) => "0xcdca1753" + w(0x40) + w(n) + w(p.length / 2) + pad(p);
const encL1 = (b) => "0x49948e0e" + w(0x20) + w(b.length / 2) + pad(b);
// NodeInterface.gasEstimateComponents(address,bool,bytes), selector 0xc94e6eeb.
const encGasComponents = (to, data) =>
  "0xc94e6eeb" + w(BigInt(to)) + w(0) + w(0x60) + w((data.length - 2) / 2) + pad(data.slice(2));
const feeHex = (n) => n.toString(16).padStart(6, "0");
const pathHex = (route, chain) => {
  const h = route.hops;
  let out = chain.tokens[h[0].from].address.slice(2).toLowerCase() + feeHex(h[0].fee);
  for (let i = 1; i < h.length; i += 1) {
    out += chain.tokens[h[i].from].address.slice(2).toLowerCase() + feeHex(h[i].fee);
  }
  out += chain.tokens[h[h.length - 1].to].address.slice(2).toLowerCase();
  return out;
};
const hw = (h, i) => {
  const c = h.replace(/^0x/, "").slice(i * 64, i * 64 + 64);
  if (c.length !== 64) throw new Error("short hex answer at word " + i);
  return BigInt("0x" + c);
};

async function rpc(urls, method, params, f) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  let last = "";
  for (const url of urls) {
    try {
      const r = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      if (!r.ok) { last = `HTTP ${r.status} from ${url}`; continue; }
      const d = await r.json();
      if (d.error) { last = `${d.error.message || "RPC error"} from ${url}`; continue; }
      if (d.result === undefined || d.result === null) { last = `no result from ${url}`; continue; }
      return d.result;
    } catch (e) { last = `${e && e.message ? e.message : e} from ${url}`; }
  }
  throw new Error(`${method} failed: ${last}`);
}

async function price(chain, token, f) {
  const res = await f("https://api.dexscreener.com/latest/dex/tokens/" + token.address, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`price read failed: HTTP ${res.status}`);
  const data = await res.json();
  const pairs = (data.pairs || []).filter((p) =>
    p && p.chainId === chain.dexChainId && p.baseToken &&
    p.baseToken.address.toLowerCase() === token.address.toLowerCase() && Number(p.priceUsd) > 0
  );
  if (!pairs.length) throw new Error(`price read failed: no ${chain.name} pair for ` + token.address);
  pairs.sort((a, b) => Number((b.liquidity && b.liquidity.usd) || 0) - Number((a.liquidity && a.liquidity.usd) || 0));
  const p = pairs[0];
  return { priceUsd: Number(p.priceUsd), pair: p.pairAddress, at: new Date().toISOString(), source: "dexscreener" };
}

const toUsd = (wei, eth) => (Number(wei) / 1e18) * eth;
const money = (v) => (Number.isFinite(v) ? "$" + v.toFixed(2) : "n/a");
const moneyFine = (v) => {
  if (!Number.isFinite(v)) return "n/a";
  const a = Math.abs(v);
  if (a === 0) return "$0.00";
  if (a < 0.01) return "$" + v.toFixed(6);
  return "$" + v.toFixed(4);
};
const signedMoney = (v) => {
  if (!Number.isFinite(v)) return "n/a";
  const a = Math.abs(v);
  const s = a < 0.01 ? a.toFixed(6) : a.toFixed(4);
  return (v < 0 ? "-" : "+") + "$" + s;
};
const formatImpact = (bps) =>
  bps === null || bps === undefined || !Number.isFinite(bps)
    ? "FAILED — price impact not measured"
    : bps.toFixed(4) + " bps";

export function routeConfigIssue(route) {
  if (!route) return "unknown route";
  const chain = CHAINS[route.chain];
  if (!chain) return "unknown chain " + route.chain;
  if (!chain.quoter || !chain.quoterSource || !chain.quoterSource.url || !chain.quoterSource.readAt) {
    return "router setting has no source URL and read time";
  }
  if (!Array.isArray(route.hops) || route.hops.length === 0) return "route has no hops";
  for (const sym of [route.tokenIn, route.tokenOut, ...route.hops.flatMap((h) => [h.from, h.to])]) {
    const t = chain.tokens[sym];
    if (!t) return "unknown token " + sym;
    if (!t.source || !t.source.url || !t.source.readAt) return "token " + sym + " has no source URL and read time";
  }
  for (const h of route.hops) {
    if (!Number.isFinite(h.fee) || h.fee <= 0) return `pool fee for ${h.from}>${h.to} is not confirmed`;
    if (!h.pool) return `pool for ${h.from}>${h.to} fee ${h.fee} is not confirmed from a source`;
    if (!h.source || !h.source.url || !h.source.readAt) {
      return `pool source for ${h.from}>${h.to} fee ${h.fee} is not confirmed`;
    }
    if (h.liquiditySource && (!h.liquiditySource.url || !h.liquiditySource.readAt)) {
      return `liquidity source for ${h.from}>${h.to} fee ${h.fee} is not confirmed`;
    }
  }
  return null;
}

export function evaluatePreflight(i) {
  const c = i.caps;
  const amount = Number(i.amountUsd), out = Number(i.quoteOutUsd), gwei = Number(i.gasGwei);
  const gas = Number(i.gasUsd), l1 = Number(i.l1Usd), rev = Number(i.revertUsd);
  const flashFeeBps = Number(i.flashFeeBps || 0);
  const flashOk = Number.isFinite(flashFeeBps) && flashFeeBps >= 0;
  const flash = flashOk ? (amount > 0 ? (amount * flashFeeBps) / 10000 : 0) : NaN;
  const reasons = [];
  if (!(amount > 0)) reasons.push("trade size must be above $0");
  if (!(out > 0)) reasons.push("quote returned no output");
  if (!(gas >= 0)) reasons.push("gas cost is not valid");
  if (!(l1 >= 0)) reasons.push("L1 cost is not valid");
  if (!(rev >= 0)) reasons.push("revert reserve is not valid");
  if (!flashOk) reasons.push("flash fee is not valid");
  if (amount > c.MAX_TRADE_USD) reasons.push(`size $${amount.toFixed(2)} is above MAX_TRADE_USD $${c.MAX_TRADE_USD.toFixed(2)}`);
  if (!(gwei >= 0)) reasons.push("gas price is not valid");
  else if (gwei > c.MAX_GAS_GWEI) reasons.push(`gas ${gwei} gwei is above MAX_GAS_GWEI ${c.MAX_GAS_GWEI}`);
  const slip = out > 0 ? (out * c.SLIPPAGE_BPS) / 10000 : NaN;
  const costs = gas + l1 + slip + rev + flash;
  const net = out - costs;
  const edge = net - amount;
  const edgeBps = amount > 0 ? (edge / amount) * 10000 : -Infinity;
  const poolFees = Number(i.poolFeesUsd || 0);
  const declaredFee = i.swapFeeBps === undefined || i.swapFeeBps === null ? NaN : Number(i.swapFeeBps);
  const swapFeeBps = Number.isFinite(declaredFee) && declaredFee >= 0
    ? declaredFee
    : (amount > 0 ? (poolFees / amount) * 10000 : NaN);
  const swapFeeEffectiveBps = amount > 0 ? (poolFees / amount) * 10000 : NaN;
  const grossEdge = out - amount;
  const grossEdgeBps = amount > 0 ? (grossEdge / amount) * 10000 : -Infinity;
  const floorUsd = amount > 0 ? (amount * c.MIN_EDGE_BPS) / 10000 : NaN;
  const requiredOutUsd = amount + costs + floorUsd;
  const clearsCostsPlusFloor = Number.isFinite(out) && out > 0 && Number.isFinite(costs) && Number.isFinite(requiredOutUsd) && out >= requiredOutUsd;
  if (edgeBps < c.MIN_EDGE_BPS) {
    reasons.push(`net edge ${Number.isFinite(edgeBps) ? edgeBps.toFixed(1) : "invalid"} bps is below MIN_EDGE_BPS ${c.MIN_EDGE_BPS}`);
  }
  if (!clearsCostsPlusFloor) {
    reasons.push(`gross edge ${Number.isFinite(grossEdgeBps) ? grossEdgeBps.toFixed(1) : "invalid"} bps does not clear costs $${Number.isFinite(costs) ? costs.toFixed(6) : "invalid"} plus ${c.MIN_EDGE_BPS} bps floor`);
  }
  const guard = i.routeId ? FAILED_ATTEMPT_GUARDS[i.routeId] : null;
  let attemptGuard = null;
  if (guard) {
    const failures = [];
    if (!clearsCostsPlusFloor) {
      failures.push(`gross edge ${Number.isFinite(grossEdgeBps) ? grossEdgeBps.toFixed(1) : "invalid"} bps does not clear costs plus ${c.MIN_EDGE_BPS} bps floor`);
    }
    if (guard.combinedFeeFloorBps !== undefined && Number.isFinite(swapFeeBps) && swapFeeBps >= guard.combinedFeeFloorBps) {
      failures.push(`combined pool fee ${swapFeeBps} bps is at or above ${guard.combinedFeeFloorBps} bps`);
    }
    if (guard.poolFeeFloorBps !== undefined && Number.isFinite(swapFeeBps) && swapFeeBps >= guard.poolFeeFloorBps) {
      failures.push(`pool fee ${swapFeeBps} bps is at or above the ${c.MIN_EDGE_BPS} bps floor`);
    }
    if (guard.roundTrip && i.roundTripNetUsd !== undefined) {
      const rt = Number(i.roundTripNetUsd);
      if (!Number.isFinite(rt) || rt <= 0) {
        failures.push(`round-trip net ${Number.isFinite(rt) ? "$" + rt.toFixed(6) : "invalid"} is not above $0`);
      }
    }
    attemptGuard = {
      attemptId: guard.attemptId, code: guard.code, routeId: i.routeId,
      blocked: failures.length > 0, failures, requirement: guard.requirement,
    };
    if (failures.length > 0) {
      reasons.push(`failed-attempt guard ${guard.code} (${guard.attemptId}): ${failures.join("; ")}; ${guard.requirement}`);
    }
  }
  const batchGuard = i.routeId ? BATCH2_GROSS_EDGE_GUARDS[i.routeId] : null;
  let batchAttemptGuard = null;
  if (batchGuard) {
    const negative = !Number.isFinite(grossEdgeBps) || grossEdgeBps <= 0;
    const failures = negative
      ? [`gross edge ${Number.isFinite(grossEdgeBps) ? grossEdgeBps.toFixed(1) : "invalid"} bps is not above 0 bps before costs`]
      : [];
    batchAttemptGuard = {
      attemptId: batchGuard.attemptId, code: batchGuard.code, routeId: i.routeId,
      blocked: negative, failures, requirement: batchGuard.requirement,
    };
    if (negative) {
      reasons.push(`failed-attempt guard ${batchGuard.code} (${batchGuard.attemptId}): ${failures.join("; ")}; ${batchGuard.requirement}`);
    }
  }
  return {
    decision: reasons.length ? "REFUSE" : "PASS", route: i.route || ROUTE, routeId: i.routeId || null, amountUsd: amount,
    poolFeesUsd: poolFees, swapFeeUsd: poolFees, swapFeeBps, swapFeeEffectiveBps,
    poolFeeLabel: i.poolFeeLabel || "0.05% + 1.00%",
    quoteOutUsd: out, slippageBps: c.SLIPPAGE_BPS, slippageUsd: slip, gasGwei: gwei, gasUsd: gas,
    l1Usd: l1, revertUsd: rev, flashFeeBps: flashOk ? flashFeeBps : NaN, flashFeeUsd: flash,
    costsUsd: costs, netUsd: net, edgeUsd: edge, edgeBps, netProfitUsd: edge,
    grossEdgeUsd: grossEdge, grossEdgeBps, floorUsd, requiredOutUsd, clearsCostsPlusFloor, attemptGuard,
    batchAttemptGuard,
    attemptPass: Number.isFinite(edge) && edge > 0,
    floorBps: c.MIN_EDGE_BPS, clearsFloor: Number.isFinite(edgeBps) && edgeBps >= c.MIN_EDGE_BPS, reasons,
  };
}

export function formatPreflight(r) {
  const lines = [`${r.decision} ${r.route} $${r.amountUsd.toFixed(2)}`];
  if (r.blockNumber) lines.push(`block ${r.blockNumber} at ${r.blockTime}`);
  if (r.amountIn) lines.push(`input ${r.amountIn} / quote ${r.quoteOut}`);
  lines.push(`quote value ${money(r.quoteOutUsd)}`);
  lines.push(`pool fees ${money(r.poolFeesUsd)} (${r.poolFeeLabel}, inside router quote)`);
  lines.push(`gas ${r.gasGwei} gwei = ${money(r.gasUsd)}`);
  lines.push(`L1 cost ${money(r.l1Usd)}`);
  lines.push(`slippage ${r.slippageBps} bps = ${money(r.slippageUsd)}`);
  lines.push(`revert reserve ${money(r.revertUsd)}`);
  lines.push(`net ${money(r.netUsd)} | edge ${Number.isFinite(r.edgeBps) ? r.edgeBps.toFixed(1) + " bps" : "n/a"}`);
  if (r.prices && r.prices.cbBTC && r.prices.cbZEC && r.prices.ETH) {
    lines.push(`prices ${r.prices.cbBTC.at} cbBTC ${money(r.prices.cbBTC.priceUsd)}, cbZEC ${money(r.prices.cbZEC.priceUsd)}, ETH ${money(r.prices.ETH.priceUsd)}`);
  }
  for (const x of r.reasons) lines.push("  - " + x);
  return lines.join("\n");
}

export function formatRouteDetail(r) {
  const lines = [`${r.decision} ${r.route} $${r.amountUsd.toFixed(2)}`];
  lines.push(`route ${r.tableRoute || r.route}`);
  lines.push(`notional $${r.amountUsd.toFixed(2)}`);
  lines.push(`quoted out ${r.quoteOut} (${money(r.quoteOutUsd)})`);
  lines.push(`price impact ${formatImpact(r.priceImpactBps)}`);
  lines.push(`pool fee ${moneyFine(r.poolFeesUsd)} (${r.poolFeeLabel}, ${Number.isFinite(r.swapFeeBps) ? r.swapFeeBps + " bps" : "n/a bps"}, inside router quote)`);
  lines.push(`swap fee effective ${Number.isFinite(r.swapFeeEffectiveBps) ? r.swapFeeEffectiveBps.toFixed(2) + " bps" : "n/a"}`);
  lines.push(`gross edge ${signedMoney(r.grossEdgeUsd)} (${Number.isFinite(r.grossEdgeBps) ? r.grossEdgeBps.toFixed(1) : "n/a"} bps) | clears costs plus floor: ${r.clearsCostsPlusFloor ? "YES" : "NO"} (needs ${moneyFine(r.requiredOutUsd)})`);
  lines.push(`network fee ${moneyFine(r.networkFeeUsd)} (gas ${r.gasGwei} gwei = ${moneyFine(r.gasUsd)}; L1 ${moneyFine(r.l1Usd)})`);
  lines.push(`flash fee ${moneyFine(r.flashFeeUsd)} (${r.flashFeeBps} bps)`);
  lines.push(`net gap ${signedMoney(r.edgeUsd)}`);
  lines.push(`net profit ${signedMoney(r.netProfitUsd)} | attempt ${r.attemptPass ? "PASS" : "FAIL"}`);
  if (r.attemptGuard) lines.push(`failed-attempt guard ${r.attemptGuard.code} (${r.attemptGuard.attemptId}): ${r.attemptGuard.blocked ? "BLOCKED" : "CLEAR"}`);
  if (r.batchAttemptGuard) lines.push(`failed-attempt guard ${r.batchAttemptGuard.code} (${r.batchAttemptGuard.attemptId}): ${r.batchAttemptGuard.blocked ? "BLOCKED" : "CLEAR"}`);
  lines.push(`net edge ${Number.isFinite(r.edgeBps) ? r.edgeBps.toFixed(1) : "n/a"} bps`);
  lines.push(`clears MIN_EDGE_BPS ${r.floorBps}: ${r.clearsFloor ? "YES" : "NO"} (net edge ${Number.isFinite(r.edgeBps) ? r.edgeBps.toFixed(1) : "n/a"} bps)`);
  lines.push(`block ${r.blockNumber} at ${r.blockTime}`);
  lines.push(`quote time ${r.quoteTimeUtc} (age ${Number.isFinite(r.quoteAgeSec) ? r.quoteAgeSec.toFixed(3) : "n/a"} s after block)`);
  lines.push(`source URL ${r.sourceUrl}`);
  lines.push(`read time UTC ${r.readAt}`);
  for (const x of r.reasons) lines.push("  - " + x);
  return lines.join("\n");
}

export const TABLE_HEADER =
  "route | notional | quoted out | price impact | pool fee | network fee | net gap | net edge bps | clears MIN_EDGE_BPS 30 | block | source URL | read time UTC | result";

export function formatRow(r) {
  return [
    r.tableRoute || r.route,
    "$" + r.amountUsd.toFixed(2),
    `${r.quoteOut} (${money(r.quoteOutUsd)})`,
    formatImpact(r.priceImpactBps),
    `${moneyFine(r.poolFeesUsd)} (${r.poolFeeLabel}, inside router quote)`,
    `${moneyFine(r.networkFeeUsd)} (gas ${r.gasGwei} gwei = ${moneyFine(r.gasUsd)}; L1 ${moneyFine(r.l1Usd)})`,
    signedMoney(r.edgeUsd),
    `${Number.isFinite(r.edgeBps) ? r.edgeBps.toFixed(1) : "n/a"} bps`,
    `${r.clearsFloor ? "YES" : "NO"} (${Number.isFinite(r.edgeBps) ? r.edgeBps.toFixed(1) : "n/a"} vs ${r.floorBps})`,
    r.blockNumber,
    r.sourceUrl,
    r.readAt,
    `${r.decision}${r.reasons.length ? " — " + r.reasons.join("; ") : ""}`,
  ].join(" | ");
}

export function formatAllResults(results) {
  const lines = [TABLE_HEADER];
  for (const item of results) {
    if (item.status === "SKIPPED") lines.push(`SKIPPED ${item.label}: ${item.reason}`);
    else if (item.status === "FAILED") lines.push(`FAILED ${item.label}: ${item.reason}`);
    else lines.push(formatRow(item.result));
  }
  return lines.join("\n");
}

export function priceImpactBps(route, chain, amountInRaw, quoteOutRaw, sqrtByPool) {
  const Q192 = 1n << 192n;
  const SCALE = 10n ** 18n;
  let spot = amountInRaw * SCALE;
  for (const h of route.hops) {
    const sqrt = sqrtByPool[h.pool.toLowerCase()];
    if (!sqrt || sqrt <= 0n) throw new Error("pool sqrtPriceX96 read failed for " + h.pool);
    const inAddr = chain.tokens[h.from].address.toLowerCase();
    const outAddr = chain.tokens[h.to].address.toLowerCase();
    const zeroForOne = BigInt(inAddr) < BigInt(outAddr);
    spot = zeroForOne ? (spot * sqrt * sqrt) / Q192 : (spot * Q192) / (sqrt * sqrt);
    spot = (spot * BigInt(1000000 - h.fee)) / 1000000n;
  }
  if (spot <= 0n) throw new Error("spot output is zero, cannot compute price impact");
  const diff = spot - quoteOutRaw * SCALE;
  return Number((diff * 100000000n) / spot) / 10000;
}

export async function runPreflight(o = {}) {
  const amount = o.amountUsd === undefined ? 45 : Number(o.amountUsd);
  const f = o.fetchImpl || fetch;
  const caps = o.caps || loadCaps();
  if (!(amount > 0)) throw new Error("amount USD must be above $0");
  const routeId = o.routeId || DEFAULT_ROUTE_ID;
  const route = o.routeDef || ROUTES[routeId];
  if (!route) throw new Error("unknown route " + routeId + "; use one of " + ROUTE_IDS.join(", "));
  const issue = routeConfigIssue(route);
  if (issue) {
    const err = new Error(issue);
    err.code = "SKIPPED";
    throw err;
  }
  const chain = CHAINS[route.chain];
  const urls = o.rpcUrls || chain.rpc;
  const includeImpact = o.includeImpact !== undefined ? Boolean(o.includeImpact) : !route.legacy;
  const inTok = chain.tokens[route.tokenIn];
  const outTok = chain.tokens[route.tokenOut];
  const gasTok = chain.tokens[chain.gasToken];

  const uniqueTokens = [];
  for (const [sym, t] of [[route.tokenIn, inTok], [route.tokenOut, outTok], [chain.gasToken, gasTok]]) {
    if (!uniqueTokens.some((u) => u.token.address.toLowerCase() === t.address.toLowerCase())) {
      uniqueTokens.push({ sym, token: t });
    }
  }
  const blockParam = o.blockNumber === undefined || o.blockNumber === null
    ? "latest"
    : "0x" + BigInt(o.blockNumber).toString(16);
  const [block, priceReads] = await Promise.all([
    rpc(urls, "eth_getBlockByNumber", [blockParam, false], f),
    Promise.all(uniqueTokens.map((u) => {
      const pinned = o.prices && (o.prices[u.sym] || (u.sym === chain.gasToken ? o.prices.ETH : null));
      return pinned ? Promise.resolve(pinned) : price(chain, u.token, f);
    })),
  ]);
  const priceByAddress = new Map(uniqueTokens.map((u, i) => [u.token.address.toLowerCase(), priceReads[i]]));
  const pIn = priceByAddress.get(inTok.address.toLowerCase());
  const pOut = priceByAddress.get(outTok.address.toLowerCase());
  const pEth = priceByAddress.get(gasTok.address.toLowerCase());
  const tag = block.number;
  const amountInRaw = BigInt(Math.max(1, Math.floor((amount / pIn.priceUsd) * 10 ** inTok.decimals)));
  const quoteData = encQuote(pathHex(route, chain), amountInRaw);

  let outRaw, gasEst, gasPrice, gasUsd, l1Usd, gasGwei, slotResults;
  if (route.chain === "arbitrum") {
    const calls = [
      rpc(urls, "eth_call", [{ to: chain.quoter, data: quoteData }, tag], f),
      rpc(urls, "eth_call", [{ to: chain.nodeInterface, data: encGasComponents(chain.quoter, quoteData) }, tag], f),
    ];
    if (includeImpact) {
      for (const h of route.hops) {
        calls.push(rpc(urls, "eth_call", [{ to: h.pool, data: "0x3850c7bd" }, tag], f));
      }
    }
    const res = await Promise.all(calls);
    const qh = res[0];
    const nih = res[1];
    outRaw = hw(qh, 0);
    gasEst = hw(nih, 0);
    const gasForL1 = hw(nih, 1);
    const baseFee = hw(nih, 2);
    const l1Gas = gasForL1 > gasEst ? gasEst : gasForL1;
    const l2Gas = gasEst - l1Gas;
    gasPrice = baseFee;
    gasGwei = Number(gasPrice) / 1e9;
    gasUsd = toUsd(l2Gas * gasPrice, pEth.priceUsd);
    l1Usd = toUsd(l1Gas * gasPrice, pEth.priceUsd);
    slotResults = res.slice(2);
  } else {
    const calls = [
      rpc(urls, "eth_call", [{ to: chain.quoter, data: quoteData }, tag], f),
      rpc(urls, "eth_gasPrice", [tag], f),
      rpc(urls, "eth_call", [{ to: chain.gasOracle, data: encL1("01".repeat(160)) }, tag], f),
    ];
    if (includeImpact) {
      for (const h of route.hops) {
        calls.push(rpc(urls, "eth_call", [{ to: h.pool, data: "0x3850c7bd" }, tag], f));
      }
    }
    const res = await Promise.all(calls);
    const qh = res[0];
    outRaw = hw(qh, 0);
    gasEst = hw(qh, 3);
    gasPrice = BigInt(res[1]);
    gasGwei = Number(gasPrice) / 1e9;
    gasUsd = toUsd(gasEst * gasPrice, pEth.priceUsd);
    l1Usd = toUsd(BigInt(res[2]), pEth.priceUsd);
    slotResults = res.slice(3);
  }

  const sqrtByPool = {};
  if (includeImpact) {
    route.hops.forEach((h, i) => {
      sqrtByPool[h.pool.toLowerCase()] = hw(slotResults[i], 0);
    });
  }
  const impact = includeImpact ? priceImpactBps(route, chain, amountInRaw, outRaw, sqrtByPool) : null;
  const outHuman = Number(outRaw) / 10 ** outTok.decimals;
  const feeFraction = route.hops.reduce((acc, h) => acc * (1 - h.fee / 1e6), 1);
  const fees = amount * (1 - feeFraction);
  const poolFeeLabel = route.hops.map((h) => (h.fee / 10000).toFixed(2) + "%").join(" + ");
  const readAt = o.readAt || new Date().toISOString();
  const blockTimeMs = Number(BigInt(block.timestamp)) * 1000;
  const quoteAgeSec = Number.isFinite(Date.parse(readAt)) ? Math.max(0, (Date.parse(readAt) - blockTimeMs) / 1000) : null;
  const r = evaluatePreflight({
    route: route.label,
    routeId: route.id,
    amountUsd: amount,
    quoteOutUsd: outHuman * pOut.priceUsd,
    poolFeesUsd: fees,
    swapFeeBps: routeFeeBps(route),
    poolFeeLabel,
    gasGwei,
    gasUsd,
    l1Usd,
    revertUsd: gasUsd + l1Usd,
    flashFeeBps: o.flashFeeBps === undefined ? 0 : Number(o.flashFeeBps),
    caps,
  });
  const prices = {};
  prices[route.tokenIn] = pIn;
  prices[route.tokenOut] = pOut;
  prices.ETH = pEth;
  return {
    ...r,
    routeId: route.id,
    chain: route.chain,
    tableRoute: route.tableRoute || route.label,
    blockNumber: BigInt(block.number).toString(),
    blockTag: tag,
    blockTime: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(),
    amountIn: (Number(amountInRaw) / 10 ** inTok.decimals).toFixed(inTok.decimals) + " " + route.tokenIn,
    quoteOut: outHuman.toFixed(outTok.decimals) + " " + route.tokenOut,
    gasEstimate: gasEst.toString(),
    networkFeeUsd: gasUsd + l1Usd,
    priceImpactBps: impact,
    sourceUrl: chain.explorerBlock + BigInt(block.number).toString(),
    readAt,
    quoteTimeUtc: readAt,
    quoteAgeSec,
    prices,
  };
}

export async function runAllRoutes(o = {}) {
  const amountUsd = o.amountUsd === undefined ? 45 : Number(o.amountUsd);
  const ids = o.routeIds || ROUTE_IDS;
  const defs = o.routeDefs || ROUTES;
  const results = [];
  for (const id of ids) {
    const route = defs[id];
    const label = route ? route.tableRoute || route.label : id;
    try {
      const r = await runPreflight({ ...o, amountUsd, routeId: id, routeDef: route, includeImpact: true });
      results.push({ status: r.decision, routeId: id, label, result: r });
    } catch (e) {
      const skipped = Boolean(e && e.code === "SKIPPED");
      results.push({
        status: skipped ? "SKIPPED" : "FAILED",
        routeId: id,
        label,
        reason: e && e.message ? e.message : String(e),
      });
    }
  }
  return results;
}

const USAGE =
  "usage: node scripts/quoter-preflight.mjs [usd] [--all] [--route <route-id>]\n" +
  "routes: " + ROUTE_IDS.join(", ");

function parseArgs(argv) {
  let amount = 45;
  let all = false;
  let routeId = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--all") all = true;
    else if (a === "--route") {
      routeId = argv[i + 1];
      i += 1;
      if (!routeId) throw new Error(USAGE);
    } else if (a.startsWith("--")) throw new Error("unknown option " + a + "\n" + USAGE);
    else {
      amount = Number(a);
      if (!(amount > 0)) throw new Error(USAGE);
    }
  }
  if (all && routeId) throw new Error("use either --all or --route, not both\n" + USAGE);
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error(USAGE);
  return { amount, all, routeId };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.all) {
    const results = await runAllRoutes({ amountUsd: args.amount, includeImpact: true });
    console.log(formatAllResults(results));
    process.exitCode = results.every((r) => r.status === "PASS") ? 0 : 1;
    return;
  }
  if (args.routeId) {
    const route = ROUTES[args.routeId];
    const label = route ? route.tableRoute || route.label : args.routeId;
    try {
      const r = await runPreflight({
        amountUsd: args.amount,
        routeId: args.routeId,
        includeImpact: true,
      });
      console.log(formatRouteDetail(r));
      process.exitCode = r.decision === "PASS" ? 0 : 1;
    } catch (e) {
      if (e && e.code === "SKIPPED") console.log(`SKIPPED ${label}: ${e.message}`);
      else console.log(`FAILED ${label}: ${e && e.message ? e.message : e}`);
      process.exitCode = 1;
    }
    return;
  }
  const r = await runPreflight({ amountUsd: args.amount });
  console.log(formatPreflight(r));
  process.exitCode = r.decision === "PASS" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.log("FAILED " + ROUTE);
    console.log("  - " + (e && e.message ? e.message : e));
    process.exitCode = 1;
  });
}
