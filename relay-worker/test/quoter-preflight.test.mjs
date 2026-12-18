// Small check for the read-only Quoter preflight pass, refuse, mocked quote,
// SKIPPED and FAILED paths.
//
//   node test/quoter-preflight.test.mjs

import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import {
  BATCH2_GROSS_EDGE_GUARDS,
  CHAINS,
  comparisonCandidates,
  DEFAULT_ROUTE_ID,
  evaluatePreflight,
  FAILED_ATTEMPT_GUARDS,
  formatAllResults,
  formatPreflight,
  formatRouteDetail,
  loadCaps,
  priceImpactBps,
  ROUTE_IDS,
  ROUTES,
  routeConfigIssue,
  routeFeeBps,
  roundTripNetUsd,
  runAllRoutes,
  runPreflight,
  runRouteComparison,
  selectBestRoute,
} from "../scripts/quoter-preflight.mjs";

let pass = 0;
let fail = 0;

function check(name, condition, detail) {
  if (condition) {
    pass += 1;
    console.log("  ok   " + name);
  } else {
    fail += 1;
    console.log("  FAIL " + name);
    console.log("       " + detail);
  }
}

const caps = loadCaps();
const base = {
  amountUsd: 45,
  quoteOutUsd: 46.5,
  poolFeesUsd: 0.67,
  gasGwei: 0.006,
  gasUsd: 0.02,
  l1Usd: 0.002,
  revertUsd: 0.022,
  caps,
};

const passResult = evaluatePreflight(base);
const passText = formatPreflight(passResult);
check("pass: $45 above 30 bps prints PASS", passResult.decision === "PASS", "got " + passResult.decision + " reasons=" + passResult.reasons.join("; "));
check("pass: net subtracts gas, L1, slippage and revert", Math.abs(passResult.netUsd - 46.3165) < 1e-6, "net=" + passResult.netUsd);
check("pass: printed first line is PASS", passText.startsWith("PASS cbBTC>cbZEC $45.00"), passText.split("\n")[0]);
check("pass: pool fees are named inside the router quote", passText.includes("inside router quote"), passText);

const lossResult = evaluatePreflight({ ...base, quoteOutUsd: 44.5 });
const lossText = formatPreflight(lossResult);
check("refuse: costs erase the edge", lossResult.decision === "REFUSE" && lossResult.reasons.some((r) => r.includes("MIN_EDGE_BPS")), "got " + lossResult.decision + " reasons=" + lossResult.reasons.join("; "));
check("refuse: printed first line is REFUSE", lossText.startsWith("REFUSE cbBTC>cbZEC $45.00"), lossText.split("\n")[0]);

// Chenzo's attempt rule: a positive gross net value with no profit is a failed attempt.
check(
  "attempt rule: positive net value with negative profit is FAIL",
  lossResult.netUsd > 0 && lossResult.netProfitUsd < 0 && lossResult.attemptPass === false,
  "netUsd=" + lossResult.netUsd + " netProfitUsd=" + lossResult.netProfitUsd + " attemptPass=" + lossResult.attemptPass
);
const flashResult = evaluatePreflight({ ...base, flashFeeBps: 5 });
check(
  "flash fee: 5 bps is a cost and lowers net profit",
  Math.abs(flashResult.flashFeeUsd - 0.0225) < 1e-9 && Math.abs(flashResult.netProfitUsd - (passResult.netProfitUsd - 0.0225)) < 1e-9,
  "flashFeeUsd=" + flashResult.flashFeeUsd + " netProfitUsd=" + flashResult.netProfitUsd
);
const winResult = evaluatePreflight({ ...base, quoteOutUsd: 50.5 });
check(
  "attempt rule: positive net profit marks PASS",
  winResult.netProfitUsd > 0 && winResult.attemptPass === true,
  "netProfitUsd=" + winResult.netProfitUsd + " attemptPass=" + winResult.attemptPass
);

// m101 gap fixes: every failed m100 route has a non-null swap fee bps, a gross
// edge guard, its own failed-attempt guard code, and a recorded-value check.
const expectedFeeBps = {
  "base:cbBTC>cbZEC": 105,
  "base:cbBTC>WETH": 5,
  "base:WETH>cbBTC": 5,
  "base:WETH>USDC": 30,
  "base:cbBTC>USDC": 5,
  "arbitrum:WETH>USDC": 5,
  "arbitrum:WETH>WBTC": 5,
  "arbitrum:ARB>WETH": 5,
};
const feeBpsIssues = ROUTE_IDS.filter((id) => routeFeeBps(ROUTES[id]) !== expectedFeeBps[id]);
check("fee bps: every route has a non-null declared swap fee bps", feeBpsIssues.length === 0, JSON.stringify(feeBpsIssues.map((id) => [id, routeFeeBps(ROUTES[id])])));
check("fee bps: two-hop cbBTC>cbZEC is 5 + 100 = 105 bps", ROUTES["base:cbBTC>cbZEC"].hops.map((h) => h.fee / 100).join("+") === "5+100" && routeFeeBps(ROUTES["base:cbBTC>cbZEC"]) === 105, "bps=" + routeFeeBps(ROUTES["base:cbBTC>cbZEC"]));
check("round trip: sum of two legs is negative when one leg loses", roundTripNetUsd(-0.102767, -0.05) === -0.152767 && roundTripNetUsd(-0.05, 0.08) === 0.03, "got " + roundTripNetUsd(-0.102767, -0.05));
const failedAttemptCases = [
  { attemptId: "m100-a01", routeId: "arbitrum:WETH>USDC", quoteOutUsd: 49.949922064800006, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.020094, gasUsd: 0.00394575077113308, l1Usd: 0.00001140406958964, revertUsd: 0.00395715484072272 },
  { attemptId: "m100-a02", routeId: "arbitrum:WETH>WBTC", quoteOutUsd: 49.977913467300006, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.020094, gasUsd: 0.0039559800496343405, l1Usd: 0.00001143272303082, revertUsd: 0.00396741277266516 },
  { attemptId: "m100-a03", routeId: "arbitrum:ARB>WETH", quoteOutUsd: 50.007278064844115, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.02, gasUsd: 0.0038413065054, l1Usd: 0.0000113507212, revertUsd: 0.0038526572266000003 },
  { attemptId: "m100-a05", routeId: "base:cbBTC>cbZEC", quoteOutUsd: 49.5082589502, poolFeesUsd: 0.52475, swapFeeBps: 105, gasGwei: 0.006, gasUsd: 0.001560553169952, l1Usd: 0.000000620346553265901, revertUsd: 0.001561173516505266 },
  { attemptId: "m100-a06", routeId: "base:cbBTC>WETH", quoteOutUsd: 49.90041879215809, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.006, gasUsd: 0.000736360003062, l1Usd: 0.000000620346553265901, revertUsd: 0.0007369803496152659 },
  { attemptId: "m100-a07", routeId: "base:WETH>cbBTC", quoteOutUsd: 50.0489757473, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.006, gasUsd: 0.0007971708597360001, l1Usd: 0.000000620346553265901, revertUsd: 0.000797791206289266 },
  { attemptId: "m100-a08", routeId: "base:WETH>USDC", quoteOutUsd: 49.8450279987, poolFeesUsd: 0.15, swapFeeBps: 30, gasGwei: 0.006, gasUsd: 0.0006231939595560001, l1Usd: 0.000000620346553265901, revertUsd: 0.000623814306109266 },
  { attemptId: "m100-a09", routeId: "base:cbBTC>USDC", quoteOutUsd: 50.0012273772, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.006, gasUsd: 0.0006836123229779999, l1Usd: 0.000000620346553265901, revertUsd: 0.0006842326695312658 },
];
for (const c of failedAttemptCases) {
  const guard = FAILED_ATTEMPT_GUARDS[c.routeId];
  const result = evaluatePreflight({ ...c, amountUsd: 50, flashFeeBps: 0, caps });
  const detail = formatRouteDetail({ ...result, route: ROUTES[c.routeId].label, tableRoute: ROUTES[c.routeId].tableRoute, quoteOut: "mock", priceImpactBps: 0, networkFeeUsd: c.gasUsd + c.l1Usd, blockNumber: "1", blockTime: "2026-12-18T03:00:00Z", quoteTimeUtc: "2026-12-18T03:00:00Z", quoteAgeSec: 1, sourceUrl: "https://example.invalid/1", readAt: "2026-12-18T03:00:00Z" });
  check(
    "failed-attempt guard: " + c.attemptId + " has " + (guard ? guard.code : "missing") + " and blocks its loss",
    Boolean(guard) && guard.attemptId === c.attemptId && result.swapFeeBps === c.swapFeeBps && Number.isFinite(result.grossEdgeBps) && result.clearsCostsPlusFloor === false && result.attemptPass === false && result.decision === "REFUSE" && result.attemptGuard && result.attemptGuard.code === guard.code && result.attemptGuard.blocked === true && result.reasons.some((x) => x.includes(guard.code)),
    "guard=" + JSON.stringify(result.attemptGuard) + " swapFeeBps=" + result.swapFeeBps + " gross=" + result.grossEdgeBps + " reasons=" + result.reasons.join("; ")
  );
  check("failed-attempt detail: " + c.attemptId + " prints gross edge, swap fee bps and guard code", detail.includes("gross edge") && detail.includes("bps") && detail.includes(guard.code), detail);
}
const rtGuard = evaluatePreflight({ ...failedAttemptCases[5], amountUsd: 50, flashFeeBps: 0, roundTripNetUsd: -0.05, caps });
check("failed-attempt guard: a07 rejects a negative WETH>cbBTC round trip", rtGuard.attemptGuard && rtGuard.attemptGuard.code === "G-A07" && rtGuard.attemptGuard.failures.some((x) => x.includes("round-trip net")), JSON.stringify(rtGuard.attemptGuard));
const feeGuard = evaluatePreflight({ ...failedAttemptCases[3], amountUsd: 50, flashFeeBps: 0, caps });
check("failed-attempt guard: a05 reports combined fee 105 bps at or above 100 bps", feeGuard.attemptGuard && feeGuard.attemptGuard.failures.some((x) => x.includes("combined pool fee 105")) && feeGuard.swapFeeBps === 105, JSON.stringify(feeGuard.attemptGuard));
const poolGuard = evaluatePreflight({ ...failedAttemptCases[6], amountUsd: 50, flashFeeBps: 0, caps });
check("failed-attempt guard: a08 reports pool fee 30 bps at or above the floor", poolGuard.attemptGuard && poolGuard.attemptGuard.failures.some((x) => x.includes("pool fee 30")) && poolGuard.swapFeeBps === 30, JSON.stringify(poolGuard.attemptGuard));
const batch2Cases = [
  { attemptId: "m103-b01", routeId: "arbitrum:WETH>USDC", quoteOutUsd: 49.98699005299999, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.0201, gasUsd: 0.0039478320262620395, l1Usd: 0.00000791436029496, revertUsd: 0.0039557463865569995 },
  { attemptId: "m103-b02", routeId: "arbitrum:WETH>WBTC", quoteOutUsd: 49.99211610740001, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.0201, gasUsd: 0.00397957861761264, l1Usd: 0.00000800982810432, revertUsd: 0.00398758844571696 },
  { attemptId: "m103-b03", routeId: "arbitrum:ARB>WETH", quoteOutUsd: 49.991163533493065, poolFeesUsd: 0.025, swapFeeBps: 5, gasGwei: 0.0201, gasUsd: 0.00387861749856756, l1Usd: 0.00000789069059016, revertUsd: 0.00388650818915772 },
];
for (const c of batch2Cases) {
  const g = BATCH2_GROSS_EDGE_GUARDS[c.routeId];
  const r = evaluatePreflight({ ...c, amountUsd: 50, flashFeeBps: 0, caps });
  check(
    "batch 2 guard: " + c.attemptId + " has " + (g ? g.code : "missing") + " and rejects negative gross edge",
    Boolean(g) && g.attemptId === c.attemptId && r.grossEdgeBps < 0 && r.batchAttemptGuard && r.batchAttemptGuard.code === g.code && r.batchAttemptGuard.blocked === true && r.reasons.some((x) => x.includes(g.code)) && r.attemptPass === false,
    "guard=" + JSON.stringify(r.batchAttemptGuard) + " gross=" + r.grossEdgeBps + " reasons=" + r.reasons.join("; ")
  );
}

const capResult = evaluatePreflight({ ...base, amountUsd: 51, quoteOutUsd: 52.7 });
check("refuse: size above $50 cap", capResult.decision === "REFUSE" && capResult.reasons.some((r) => r.includes("MAX_TRADE_USD")), "got " + capResult.decision + " reasons=" + capResult.reasons.join("; "));

// Reviewed route settings and documented sources.
const expectedIds = [
  "base:cbBTC>cbZEC",
  "base:cbBTC>WETH",
  "base:WETH>cbBTC",
  "base:WETH>USDC",
  "base:cbBTC>USDC",
  "arbitrum:WETH>USDC",
  "arbitrum:WETH>WBTC",
  "arbitrum:ARB>WETH",
];
check("routes: all eight requested routes are listed", ROUTE_IDS.join(",") === expectedIds.join(","), "got " + ROUTE_IDS.join(","));
check("routes: default route is the unchanged cbBTC>cbZEC", DEFAULT_ROUTE_ID === "base:cbBTC>cbZEC" && ROUTES[DEFAULT_ROUTE_ID].label === "cbBTC>cbZEC", "default=" + DEFAULT_ROUTE_ID);
const configIssues = ROUTE_IDS.map((id) => [id, routeConfigIssue(ROUTES[id])]).filter(([, issue]) => issue);
check("routes: every route has a sourced router, token and pool fee", configIssues.length === 0, JSON.stringify(configIssues));

// Mocked quoter for Base and Arbitrum, and for the legacy route.
const PRICE_ROWS = [
  ["base", "0x4200000000000000000000000000000000000006", "2000"],
  ["base", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "1"],
  ["base", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", "50000"],
  ["base", "0xb2000000000000000000008501b13360000cb2ec", "500"],
  ["arbitrum", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", "2000"],
  ["arbitrum", "0xaf88d065e77c8cc2239327c5edb3a432268e5831", "1"],
  ["arbitrum", "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", "50000"],
  ["arbitrum", "0x912ce59144191c1204e64559fe8253a0e49e6548", "0.5"],
];
const w = (v) => BigInt(v).toString(16).padStart(64, "0");
const jsonReply = (value) => ({ ok: true, status: 200, json: async () => value });
const rpcReply = (result) => jsonReply({ jsonrpc: "2.0", id: 1, result });
const sqrtFromPrice = (price0, price1, dec0, dec1) => {
  const rawRatio = (price0 / price1) * 10 ** (dec1 - dec0);
  return BigInt(Math.floor(Math.sqrt(rawRatio) * 2 ** 96));
};
const BASE_WETH = "0x4200000000000000000000000000000000000006";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const BASE_CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";
const BASE_CBZEC = "0xB2000000000000000000008501b13360000cb2EC";
const ARB_WETH = "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1";
const ARB_USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";

function mockFetch(opts) {
  const sqrtByPool = {};
  for (const [pool, sqrt] of Object.entries(opts.sqrtByPool || {})) sqrtByPool[pool.toLowerCase()] = sqrt;
  return async (input, init) => {
    const target = String(input);
    if (target.includes("api.dexscreener.com/latest/dex/tokens/")) {
      const addr = target.split("/").pop().toLowerCase();
      const row = PRICE_ROWS.find(([, a]) => a.toLowerCase() === addr);
      if (!row) throw new Error("mock price has no row for " + addr);
      return jsonReply({
        pairs: [
          {
            chainId: row[0],
            baseToken: { address: row[1] },
            priceUsd: row[2],
            liquidity: { usd: 1000000 },
            pairAddress: "0x00000000000000000000000000000000000000aa",
          },
        ],
      });
    }
    const body = JSON.parse(init.body);
    if (body.method === "eth_getBlockByNumber") {
      return rpcReply({ number: "0x64", timestamp: "0x68bc0000" });
    }
    if (body.method === "eth_gasPrice") return rpcReply("0x" + BigInt(opts.gasPriceWei || 1000000).toString(16));
    if (body.method === "eth_call") {
      const [{ to, data }] = body.params;
      const toLower = String(to).toLowerCase();
      if (toLower === CHAINS.base.quoter.toLowerCase() || toLower === CHAINS.arbitrum.quoter.toLowerCase()) {
        const outRaw = typeof opts.quoteOutFor === "function"
          ? opts.quoteOutFor(data, toLower)
          : (opts.quoteOutByQuoter && opts.quoteOutByQuoter[toLower]
            ? opts.quoteOutByQuoter[toLower]
            : opts.quoteOutRaw);
        return rpcReply("0x" + w(outRaw || 0n) + w(0x80) + w(0xc0) + w(opts.gasEstimate || 96430));
      }
      if (toLower === CHAINS.base.gasOracle.toLowerCase()) {
        return rpcReply("0x" + w(opts.l1Wei || 0n));
      }
      if (toLower === CHAINS.arbitrum.nodeInterface.toLowerCase()) {
        const c = opts.components || [140602n, 2859n, 20002000n, 10447030n];
        return rpcReply("0x" + c.map((v) => w(v)).join(""));
      }
      if (sqrtByPool[toLower] !== undefined) {
        return rpcReply("0x" + w(sqrtByPool[toLower]) + w(0) + w(0) + w(0) + w(0) + w(0) + w(0));
      }
      if (opts.defaultSqrt !== undefined && data && String(data).startsWith("0x3850c7bd")) {
        return rpcReply("0x" + w(opts.defaultSqrt) + w(0) + w(0) + w(0) + w(0) + w(0) + w(0));
      }
      if (data && String(data).startsWith("0x3850c7bd")) {
        return rpcReply("0x" + w(0) + w(0) + w(0) + w(0) + w(0) + w(0) + w(0));
      }
      throw new Error("mock RPC unexpected eth_call to " + to);
    }
    throw new Error("mock RPC unexpected method " + body.method);
  };
}

const baseSqrt = sqrtFromPrice(2000, 50000, 18, 8);
const arbWethUsdcSqrt = sqrtFromPrice(2000, 1, 18, 6);
const baseMock = mockFetch({
  quoteOutRaw: 24980000000000000n, // 0.02498 WETH at $2,000 = $49.96
  sqrtByPool: { "0x7aea2e8a3843516afa07293a10ac8e49906dabd1": baseSqrt },
  gasPriceWei: 1000000,
  l1Wei: 0n,
});
const baseResult = await runPreflight({
  amountUsd: 50,
  routeId: "base:cbBTC>WETH",
  fetchImpl: baseMock,
  readAt: "2026-12-17T00:00:00Z",
});
check("mock base: quote and cost fields are measured", baseResult.decision === "REFUSE" && Math.abs(baseResult.quoteOutUsd - 49.96) < 0.01 && baseResult.poolFeeLabel === "0.05%", "decision=" + baseResult.decision + " out=" + baseResult.quoteOutUsd + " label=" + baseResult.poolFeeLabel);
check("mock base: price impact is a number in bps", Number.isFinite(baseResult.priceImpactBps) && baseResult.priceImpactBps > 0, "impact=" + baseResult.priceImpactBps);
check("mock base: floor comparison is reported", baseResult.floorBps === 30 && baseResult.clearsFloor === false, "floor=" + baseResult.floorBps + " clears=" + baseResult.clearsFloor);
check("mock base: source URL and read time are printed", baseResult.sourceUrl === "https://basescan.org/block/100" && baseResult.readAt === "2026-12-17T00:00:00Z", baseResult.sourceUrl + " " + baseResult.readAt);
check(
  "mock base: quote age, flash fee and profit fields are returned",
  baseResult.quoteTimeUtc === "2026-12-17T00:00:00Z" && Number.isFinite(baseResult.quoteAgeSec) && baseResult.quoteAgeSec >= 0 && baseResult.flashFeeBps === 0 && baseResult.flashFeeUsd === 0 && Number.isFinite(baseResult.netProfitUsd) && baseResult.attemptPass === false,
  "quoteTimeUtc=" + baseResult.quoteTimeUtc + " quoteAgeSec=" + baseResult.quoteAgeSec + " flashFeeUsd=" + baseResult.flashFeeUsd + " netProfitUsd=" + baseResult.netProfitUsd + " attemptPass=" + baseResult.attemptPass
);
const flashBaseResult = await runPreflight({
  amountUsd: 50,
  routeId: "base:cbBTC>WETH",
  fetchImpl: baseMock,
  flashFeeBps: 5,
  readAt: "2026-12-17T00:00:00Z",
});
check(
  "mock base: flash fee is subtracted in the live preflight path",
  flashBaseResult.flashFeeBps === 5 && Math.abs(flashBaseResult.flashFeeUsd - 0.025) < 1e-9 && Math.abs((baseResult.netProfitUsd - flashBaseResult.netProfitUsd) - 0.025) < 1e-9,
  "flashFeeUsd=" + flashBaseResult.flashFeeUsd + " profitDelta=" + (baseResult.netProfitUsd - flashBaseResult.netProfitUsd)
);
const baseRow = formatAllResults([{ status: baseResult.decision, routeId: baseResult.routeId, label: baseResult.tableRoute, result: baseResult }]);
check("mock base: table row holds every required field", /Base cbBTC>WETH \| \$50\.00 \| .* WETH \(\$49\.96\) \| .* bps \| \$0\.0250 \(0\.05%/.test(baseRow) && baseRow.includes("clears MIN_EDGE_BPS 30") && baseRow.includes("https://basescan.org/block/100") && baseRow.includes("2026-12-17T00:00:00Z"), baseRow);

// Same-block sizing can pin the block and reuse the first price read.
let pinnedBlockParam = null;
let pinnedDexCalls = 0;
const pinnedFetch = async (input, init) => {
  const target = String(input);
  if (target.includes("api.dexscreener.com")) {
    pinnedDexCalls += 1;
    throw new Error("pinned prices must skip Dexscreener");
  }
  const body = JSON.parse(init.body);
  if (body.method === "eth_getBlockByNumber") pinnedBlockParam = body.params[0];
  return baseMock(input, init);
};
const pinnedResult = await runPreflight({
  amountUsd: 200,
  routeId: "base:cbBTC>WETH",
  fetchImpl: pinnedFetch,
  prices: baseResult.prices,
  blockNumber: "100",
  readAt: "2026-12-17T00:00:00Z",
});
check("pinned block and prices: reads the pinned block once with no new price read", pinnedBlockParam === "0x64" && pinnedDexCalls === 0 && pinnedResult.blockNumber === "100" && Number.isFinite(pinnedResult.edgeBps), "blockParam=" + pinnedBlockParam + " dexCalls=" + pinnedDexCalls + " block=" + pinnedResult.blockNumber);

const arbResult = await runPreflight({
  amountUsd: 50,
  routeId: "arbitrum:WETH>USDC",
  fetchImpl: mockFetch({
    quoteOutRaw: 49960000n, // 49.96 USDC
    sqrtByPool: { "0xc6962004f452be9203591991d15f6b388e09e8d0": arbWethUsdcSqrt },
    components: [140602n, 2859n, 20002000n, 10447030n],
  }),
  readAt: "2026-12-17T00:00:00Z",
});
check("mock arbitrum: quote and network fee are measured", arbResult.decision === "REFUSE" && Math.abs(arbResult.quoteOutUsd - 49.96) < 0.01 && arbResult.networkFeeUsd > 0 && arbResult.l1Usd > 0, "decision=" + arbResult.decision + " out=" + arbResult.quoteOutUsd + " netFee=" + arbResult.networkFeeUsd + " l1=" + arbResult.l1Usd);
check("mock arbitrum: price impact uses the Arbitrum pool", Number.isFinite(arbResult.priceImpactBps) && arbResult.priceImpactBps > 0, "impact=" + arbResult.priceImpactBps);
check("mock arbitrum: source URL is Arbitrum block explorer", arbResult.sourceUrl === "https://arbiscan.io/block/100", arbResult.sourceUrl);

const legacyResult = await runPreflight({
  amountUsd: 50,
  fetchImpl: mockFetch({
    quoteOutRaw: 9800000n, // 0.098 cbZEC at $500 = $49
    gasPriceWei: 1000000,
    l1Wei: 0n,
  }),
  readAt: "2026-12-17T00:00:00Z",
});
const legacyText = formatPreflight(legacyResult);
check("legacy: cbBTC>cbZEC keeps its old REFUSE output shape", legacyText.startsWith("REFUSE cbBTC>cbZEC $50.00") && legacyText.includes("pool fees $0.52 (0.05% + 1.00%, inside router quote)") && legacyText.includes("net $48.85 | edge -229.5 bps"), legacyText);
check("legacy: default output does not add new lines", !legacyText.includes("price impact") && !legacyText.includes("clears MIN_EDGE_BPS") && !legacyText.includes("read time UTC"), legacyText);

// Price impact accepts a multi-hop route with both legs at the same block.
const multiHop = ROUTES["base:cbBTC>cbZEC"];
const multiSpot = priceImpactBps(
  multiHop,
  CHAINS.base,
  100000n, // 0.001 cbBTC
  9800000n, // 0.098 cbZEC
  {
    "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef": sqrtFromPrice(1, 50000, 6, 8),
    "0x824ed9d2f9ca65636eba5a89d3bc3c9fe7cc3f9a": sqrtFromPrice(1, 500, 6, 8),
  }
);
check("impact: multi-hop price impact is finite", Number.isFinite(multiSpot) && multiSpot > 0, "impact=" + multiSpot);

// SKIPPED when a pool has no confirmed source. No network call is made.
const unconfirmed = JSON.parse(JSON.stringify(ROUTES["base:cbBTC>WETH"]));
unconfirmed.hops[0].pool = null;
const skipped = await runAllRoutes({
  amountUsd: 50,
  routeIds: ["base:cbBTC>WETH"],
  routeDefs: { "base:cbBTC>WETH": unconfirmed },
  fetchImpl: async () => {
    throw new Error("should not fetch an unconfirmed route");
  },
});
const skippedText = formatAllResults(skipped);
check("skip: unconfirmed pool prints SKIPPED with the reason, never zero", skipped[0].status === "SKIPPED" && skippedText.includes("SKIPPED Base cbBTC>WETH: pool for cbBTC>WETH fee 500 is not confirmed from a source"), skippedText);

// FAILED on a read error: runPreflight rejects instead of returning zero.
let readError = null;
try {
  await runPreflight({
    amountUsd: 50,
    routeId: "base:cbBTC>WETH",
    fetchImpl: async () => {
      throw new Error("mock read failed");
    },
  });
} catch (e) {
  readError = e;
}
check("failed read: runPreflight rejects with the reason", Boolean(readError) && readError.message.includes("mock read failed"), String(readError));

// m101 B39 comparison tests: a02 route choice, a06 fee-tier choice, a08 pool
// comparison. Each mocked quote is keyed by the exact candidate path so the
// test proves every candidate was quoted at the same block before selection.
function comparisonRouteKey(data, toLower) {
  const hex = String(data || "").replace(/^0x/, "").toLowerCase();
  if (!hex.startsWith("cdca1753") || hex.length < 200) return null;
  const byteLen = Number(BigInt("0x" + hex.slice(136, 200)));
  const path = hex.slice(200, 200 + byteLen * 2);
  const lastFee = parseInt(path.slice(-46, -40), 16);
  if (toLower === CHAINS.base.quoter.toLowerCase()) {
    if (path.includes("cbb7c0000ab88b473b1f5afd9ef808440eed33bf")) {
      return lastFee === 500 ? "base:cbBTC>WETH" : `base:cbBTC>WETH@${lastFee}`;
    }
    if (path.includes("4200000000000000000000000000000000000006") && path.includes("833589fcd6edb6e08f4c7c32d4f71b54bda02913")) {
      return lastFee === 3000 ? "base:WETH>USDC" : `base:WETH>USDC@${lastFee}`;
    }
  }
  if (toLower === CHAINS.arbitrum.quoter.toLowerCase()) {
    if (path.includes("af88d065e77c8cc2239327c5edb3a432268e5831")) return "arbitrum:WETH>USDC>WBTC@500+500";
    if (path.includes("2f2a2543b76a4166549f7aab2e75bef0aefc5b0f")) {
      return lastFee === 500 ? "arbitrum:WETH>WBTC" : `arbitrum:WETH>WBTC@${lastFee}`;
    }
  }
  return null;
}

function comparisonMockFetch(outByKey) {
  return mockFetch({
    defaultSqrt: 1n << 96n,
    gasPriceWei: 1000000,
    l1Wei: 0n,
    quoteOutFor: (data, toLower) => {
      const key = comparisonRouteKey(data, toLower);
      if (key !== null && Object.prototype.hasOwnProperty.call(outByKey, key)) return outByKey[key];
      throw new Error("mock comparison has no quote for " + String(key));
    },
  });
}

const a02Candidates = comparisonCandidates("arbitrum:WETH>WBTC");
const a02Ids = ["arbitrum:WETH>WBTC@100", "arbitrum:WETH>WBTC", "arbitrum:WETH>WBTC@3000", "arbitrum:WETH>WBTC@10000", "arbitrum:WETH>USDC>WBTC@500+500"];
const a02Issues = a02Candidates.map((c) => [c.id, routeConfigIssue(c)]).filter(([, issue]) => issue);
check(
  "a02 route comparison: candidates cover direct WBTC fee tiers and WETH>USDC>WBTC before selection",
  a02Candidates.map((c) => c.id).join(",") === a02Ids.join(",") && a02Candidates.some((c) => c.hops.length === 2 && c.hops[0].to === "USDC" && c.hops[1].to === "WBTC") && a02Issues.length === 0,
  JSON.stringify({ ids: a02Candidates.map((c) => c.id), issues: a02Issues })
);
const a02Compare = await runRouteComparison({
  routeId: "arbitrum:WETH>WBTC",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "arbitrum:WETH>WBTC@100": 99900n,
    "arbitrum:WETH>WBTC": 99900n,
    "arbitrum:WETH>WBTC@3000": 99800n,
    "arbitrum:WETH>WBTC@10000": 99700n,
    "arbitrum:WETH>USDC>WBTC@500+500": 100800n,
  }),
  blockNumber: "534353461",
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a02 route choice: same-block comparison picks WETH>USDC>WBTC over the direct route when only the multi-hop clears the floor",
  a02Compare.decision === "PASS" && a02Compare.chosenRouteId === "arbitrum:WETH>USDC>WBTC@500+500" && a02Compare.bestRouteId === a02Compare.chosenRouteId && a02Compare.swapFeeBps === 10 && a02Compare.compared.length === 5 && a02Compare.compared.filter((c) => c.decision === "PASS").map((c) => c.routeId).join(",") === "arbitrum:WETH>USDC>WBTC@500+500" && a02Compare.results.every((r) => r.result.blockNumber === a02Compare.blockNumber),
  JSON.stringify(a02Compare.compared)
);
const a02TierCompare = await runRouteComparison({
  routeId: "arbitrum:WETH>WBTC",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "arbitrum:WETH>WBTC@100": 100800n,
    "arbitrum:WETH>WBTC": 99900n,
    "arbitrum:WETH>WBTC@3000": 99800n,
    "arbitrum:WETH>WBTC@10000": 99700n,
    "arbitrum:WETH>USDC>WBTC@500+500": 99900n,
  }),
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a02 WBTC fee-tier choice: comparison picks the 0.01% tier when it beats the 0.05% direct route and the multi-hop",
  a02TierCompare.decision === "PASS" && a02TierCompare.chosenRouteId === "arbitrum:WETH>WBTC@100" && a02TierCompare.swapFeeBps === 1,
  JSON.stringify(a02TierCompare.compared)
);

const a06Candidates = comparisonCandidates("base:cbBTC>WETH");
check(
  "a06 fee-tier comparison: candidates include the 5 bps and 30 bps cbBTC>WETH tiers with sources",
  a06Candidates.length === 2 && a06Candidates[0].hops[0].fee === 500 && a06Candidates[1].hops[0].fee === 3000 && a06Candidates.every((c) => routeConfigIssue(c) === null && c.hops[0].source && c.hops[0].source.url && c.hops[0].source.readAt),
  JSON.stringify(a06Candidates.map((c) => [c.id, c.hops[0].fee, routeConfigIssue(c)]))
);
const a06Compare = await runRouteComparison({
  routeId: "base:cbBTC>WETH",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "base:cbBTC>WETH": 25200000000000000n,
    "base:cbBTC>WETH@3000": 24980000000000000n,
  }),
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a06 fee-tier choice: comparison picks the 5 bps tier when it clears the 30 bps floor and the 30 bps tier does not",
  a06Compare.decision === "PASS" && a06Compare.chosenRouteId === "base:cbBTC>WETH" && a06Compare.swapFeeBps === 5 && a06Compare.compared.length === 2 && a06Compare.compared.map((c) => c.swapFeeBps).sort((a, b) => a - b).join(",") === "5,30" && a06Compare.compared.some((c) => c.routeId === "base:cbBTC>WETH@3000" && c.swapFeeBps === 30 && c.decision === "REFUSE"),
  JSON.stringify(a06Compare.compared)
);
const a06Below = await runRouteComparison({
  routeId: "base:cbBTC>WETH",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "base:cbBTC>WETH": 24990000000000000n,
    "base:cbBTC>WETH@3000": 24900000000000000n,
  }),
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a06 fee-tier choice: no tier is chosen when even the cheaper 5 bps tier net is below the 30 bps floor",
  a06Below.decision === "REFUSE" && a06Below.chosenRouteId === null && a06Below.bestRouteId === "base:cbBTC>WETH" && a06Below.swapFeeBps === 5 && a06Below.clearsFloor === false && a06Below.netProfitUsd < 0,
  JSON.stringify(a06Below.compared)
);
const feeTie = selectBestRoute([
  { status: "PASS", routeId: "base:cbBTC>WETH@3000", label: "Base cbBTC>WETH 0.30%", result: { decision: "PASS", clearsFloor: true, netProfitUsd: 0.2, edgeBps: 40, grossEdgeBps: 45, swapFeeBps: 30 } },
  { status: "PASS", routeId: "base:cbBTC>WETH", label: "Base cbBTC>WETH", result: { decision: "PASS", clearsFloor: true, netProfitUsd: 0.2, edgeBps: 40, grossEdgeBps: 50, swapFeeBps: 5 } },
]);
check("a06 fee-tier tie: equal net picks the cheaper 5 bps tier", feeTie.chosenRouteId === "base:cbBTC>WETH", JSON.stringify(feeTie));

const a08Candidates = comparisonCandidates("base:WETH>USDC");
check(
  "a08 pool comparison: candidates check the 0.01% and 0.05% WETH>USDC pools before the 0.30% pool",
  a08Candidates.map((c) => c.hops[0].fee).join(",") === "100,500,3000" && a08Candidates.every((c) => routeConfigIssue(c) === null && c.hops[0].source && c.hops[0].source.url && c.hops[0].source.readAt),
  JSON.stringify(a08Candidates.map((c) => [c.id, c.hops[0].fee, routeConfigIssue(c)]))
);
const a08Compare = await runRouteComparison({
  routeId: "base:WETH>USDC",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "base:WETH>USDC@100": 49990000n,
    "base:WETH>USDC@500": 50400000n,
    "base:WETH>USDC": 49850000n,
  }),
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a08 pool choice: comparison picks the lower-fee 0.05% pool over the 0.30% pool when it clears the floor",
  a08Compare.decision === "PASS" && a08Compare.chosenRouteId === "base:WETH>USDC@500" && a08Compare.swapFeeBps === 5 && a08Compare.compared.length === 3 && a08Compare.compared.some((c) => c.routeId === "base:WETH>USDC" && c.swapFeeBps === 30 && c.decision === "REFUSE"),
  JSON.stringify(a08Compare.compared)
);
const a08Below = await runRouteComparison({
  routeId: "base:WETH>USDC",
  amountUsd: 50,
  fetchImpl: comparisonMockFetch({
    "base:WETH>USDC@100": 49950000n,
    "base:WETH>USDC@500": 49980000n,
    "base:WETH>USDC": 49850000n,
  }),
  readAt: "2026-12-18T00:00:00Z",
});
check(
  "a08 pool choice: refuses when the best pool still leaves net below the 30 bps floor",
  a08Below.decision === "REFUSE" && a08Below.chosenRouteId === null && a08Below.bestRouteId === "base:WETH>USDC@500" && a08Below.swapFeeBps === 5 && a08Below.edgeBps < 30 && a08Below.netProfitUsd < 0,
  JSON.stringify(a08Below.compared)
);

// Red proof: the real CLI with a failed read prints FAILED and exits non-zero.
const here = dirname(fileURLToPath(import.meta.url));
const relayRoot = join(here, "..");
const script = join(relayRoot, "scripts/quoter-preflight.mjs");
const failPreload = pathToFileURL(join(here, "quoter-preflight-fail-fetch.mjs")).href;
const redLegacy = spawnSync(process.execPath, ["--import", failPreload, script, "50"], { encoding: "utf8", cwd: relayRoot });
check(
  "red proof: failed read prints FAILED and exits non-zero, not zero",
  redLegacy.status !== 0 && /^FAILED /.test(redLegacy.stdout.trim()) && redLegacy.stdout.includes("red-proof forced read failure") && !redLegacy.stdout.includes("PASS") && !redLegacy.stdout.includes("REFUSE"),
  `status=${redLegacy.status} stdout=${JSON.stringify(redLegacy.stdout)} stderr=${JSON.stringify(redLegacy.stderr)}`
);
const redAll = spawnSync(process.execPath, ["--import", failPreload, script, "50", "--all"], { encoding: "utf8", cwd: relayRoot });
const failedLines = (redAll.stdout.match(/^FAILED /gm) || []).length;
check(
  "red proof: --all failed read prints FAILED for each route and exits non-zero",
  redAll.status !== 0 && failedLines === ROUTE_IDS.length && !redAll.stdout.includes("| $50.00 |"),
  `status=${redAll.status} failedLines=${failedLines} stdout=${JSON.stringify(redAll.stdout)}`
);

console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
