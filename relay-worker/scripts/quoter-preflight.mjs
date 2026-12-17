// Read-only, no-key Quoter preflight for cbBTC>cbZEC.
// Run: node scripts/quoter-preflight.mjs [usd]
// One Base block, one router quote (fees included), then subtract gas, L1,
// slippage and a revert reserve. Prints PASS or REFUSE. No key, no signer, no send.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ROUTE = "cbBTC>cbZEC";
const RPC = ["https://base-rpc.publicnode.com", "https://mainnet.base.org"];
const QV2 = "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a";
const ORACLE = "0x420000000000000000000000000000000000000F";
const TOKENS = {
  cbBTC: { address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", decimals: 8 },
  cbZEC: { address: "0xB2000000000000000000008501b13360000cb2EC", decimals: 8 },
  USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
  WETH: { address: "0x4200000000000000000000000000000000000006", decimals: 18 },
};
const FEES = [500, 10000];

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
const pathHex = () => {
  const f = (n) => n.toString(16).padStart(6, "0");
  const a = (k) => TOKENS[k].address.slice(2).toLowerCase();
  return a("cbBTC") + f(FEES[0]) + a("USDC") + f(FEES[1]) + a("cbZEC");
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

async function price(token, f) {
  const res = await f("https://api.dexscreener.com/latest/dex/tokens/" + token.address, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`price read failed: HTTP ${res.status}`);
  const data = await res.json();
  const pairs = (data.pairs || []).filter((p) =>
    p && p.chainId === "base" && p.baseToken &&
    p.baseToken.address.toLowerCase() === token.address.toLowerCase() && Number(p.priceUsd) > 0
  );
  if (!pairs.length) throw new Error("price read failed: no Base pair for " + token.address);
  pairs.sort((a, b) => Number((b.liquidity && b.liquidity.usd) || 0) - Number((a.liquidity && a.liquidity.usd) || 0));
  const p = pairs[0];
  return { priceUsd: Number(p.priceUsd), pair: p.pairAddress, at: new Date().toISOString(), source: "dexscreener" };
}

const toUsd = (wei, eth) => (Number(wei) / 1e18) * eth;
const money = (v) => (Number.isFinite(v) ? "$" + v.toFixed(2) : "n/a");

export function evaluatePreflight(i) {
  const c = i.caps;
  const amount = Number(i.amountUsd), out = Number(i.quoteOutUsd), gwei = Number(i.gasGwei);
  const gas = Number(i.gasUsd), l1 = Number(i.l1Usd), rev = Number(i.revertUsd);
  const reasons = [];
  if (!(amount > 0)) reasons.push("trade size must be above $0");
  if (!(out > 0)) reasons.push("quote returned no output");
  if (!(gas >= 0)) reasons.push("gas cost is not valid");
  if (!(l1 >= 0)) reasons.push("L1 cost is not valid");
  if (!(rev >= 0)) reasons.push("revert reserve is not valid");
  if (amount > c.MAX_TRADE_USD) reasons.push(`size $${amount.toFixed(2)} is above MAX_TRADE_USD $${c.MAX_TRADE_USD.toFixed(2)}`);
  if (!(gwei >= 0)) reasons.push("gas price is not valid");
  else if (gwei > c.MAX_GAS_GWEI) reasons.push(`gas ${gwei} gwei is above MAX_GAS_GWEI ${c.MAX_GAS_GWEI}`);
  const slip = out > 0 ? (out * c.SLIPPAGE_BPS) / 10000 : NaN;
  const costs = gas + l1 + slip + rev;
  const net = out - costs;
  const edge = net - amount;
  const edgeBps = amount > 0 ? (edge / amount) * 10000 : -Infinity;
  if (edgeBps < c.MIN_EDGE_BPS) {
    reasons.push(`net edge ${Number.isFinite(edgeBps) ? edgeBps.toFixed(1) : "invalid"} bps is below MIN_EDGE_BPS ${c.MIN_EDGE_BPS}`);
  }
  return {
    decision: reasons.length ? "REFUSE" : "PASS", route: i.route || ROUTE, amountUsd: amount,
    poolFeesUsd: Number(i.poolFeesUsd || 0), poolFeeLabel: "0.05% + 1.00%", quoteOutUsd: out,
    slippageBps: c.SLIPPAGE_BPS, slippageUsd: slip, gasGwei: gwei, gasUsd: gas, l1Usd: l1,
    revertUsd: rev, costsUsd: costs, netUsd: net, edgeUsd: edge, edgeBps, reasons,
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
  if (r.prices) {
    lines.push(`prices ${r.prices.cbBTC.at} cbBTC ${money(r.prices.cbBTC.priceUsd)}, cbZEC ${money(r.prices.cbZEC.priceUsd)}, ETH ${money(r.prices.ETH.priceUsd)}`);
  }
  for (const x of r.reasons) lines.push("  - " + x);
  return lines.join("\n");
}

export async function runPreflight(o = {}) {
  const amount = o.amountUsd === undefined ? 45 : Number(o.amountUsd);
  const f = o.fetchImpl || fetch;
  const urls = o.rpcUrls || RPC;
  const caps = o.caps || loadCaps();
  if (!(amount > 0)) throw new Error("amount USD must be above $0");
  const [block, btc, zec, eth] = await Promise.all([
    rpc(urls, "eth_getBlockByNumber", ["latest", false], f),
    price(TOKENS.cbBTC, f), price(TOKENS.cbZEC, f), price(TOKENS.WETH, f),
  ]);
  const tag = block.number;
  const amountIn = BigInt(Math.max(1, Math.floor((amount / btc.priceUsd) * 10 ** TOKENS.cbBTC.decimals)));
  const [qh, gph, l1h] = await Promise.all([
    rpc(urls, "eth_call", [{ to: QV2, data: encQuote(pathHex(), amountIn) }, tag], f),
    rpc(urls, "eth_gasPrice", [tag], f),
    rpc(urls, "eth_call", [{ to: ORACLE, data: encL1("01".repeat(160)) }, tag], f),
  ]);
  const out = hw(qh, 0);
  const gasEst = hw(qh, 3);
  const gasPrice = BigInt(gph);
  const gasUsd = toUsd(gasEst * gasPrice, eth.priceUsd);
  const l1Usd = toUsd(BigInt(l1h), eth.priceUsd);
  const outZec = Number(out) / 10 ** TOKENS.cbZEC.decimals;
  const fees = amount * (1 - (1 - FEES[0] / 1e6) * (1 - FEES[1] / 1e6));
  const r = evaluatePreflight({
    route: ROUTE, amountUsd: amount, quoteOutUsd: outZec * zec.priceUsd, poolFeesUsd: fees,
    gasGwei: Number(gasPrice) / 1e9, gasUsd, l1Usd, revertUsd: gasUsd + l1Usd, caps,
  });
  return {
    ...r, blockNumber: BigInt(block.number).toString(), blockTag: tag,
    blockTime: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(),
    amountIn: (Number(amountIn) / 10 ** TOKENS.cbBTC.decimals).toFixed(8) + " cbBTC",
    quoteOut: outZec.toFixed(8) + " cbZEC", gasEstimate: gasEst.toString(),
    prices: { cbBTC: btc, cbZEC: zec, ETH: eth },
  };
}

async function main() {
  const amount = process.argv[2] === undefined ? 45 : Number(process.argv[2]);
  if (!(amount > 0)) throw new Error("usage: node scripts/quoter-preflight.mjs [usd]");
  const r = await runPreflight({ amountUsd: amount });
  console.log(formatPreflight(r));
  process.exitCode = r.decision === "PASS" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.log("REFUSE " + ROUTE);
    console.log("  - " + (e && e.message ? e.message : e));
    process.exitCode = 1;
  });
}
