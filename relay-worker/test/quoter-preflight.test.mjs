// Small check for the read-only Quoter preflight pass and refuse paths.
//
//   node test/quoter-preflight.test.mjs

import { evaluatePreflight, formatPreflight, loadCaps } from "../scripts/quoter-preflight.mjs";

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

const capResult = evaluatePreflight({ ...base, amountUsd: 51, quoteOutUsd: 52.7 });
check("refuse: size above $50 cap", capResult.decision === "REFUSE" && capResult.reasons.some((r) => r.includes("MAX_TRADE_USD")), "got " + capResult.decision + " reasons=" + capResult.reasons.join("; "));

console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
