// PURPOSE: Pure checks for the trade-intent gate.
// Pure checks for the trade-intent gate.
//
//   node test/intent-gate.test.mjs
//
// Every refusal path is tested, then the one pass path. No network, no key,
// no signer and no send path are used or imported.

import { readFileSync } from "node:fs";
import {
  CONFIGURED_CHAIN,
  EXPECTED_CHAIN_ID,
  MAIN_VP,
  MAX_TRADE_USD,
  MIN_EDGE_BPS,
  VOTE_WINDOW_MS,
  evaluateIntent,
  formatIntentDecision,
  printIntentDecision,
} from "../src/intent-gate.js";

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

const NOW = 1765500000000;
const DECIDED_AT = NOW - 5 * 60 * 1000;
const QUOTED_AT = DECIDED_AT - 4 * 60 * 1000;
const RELEASE_EXPIRES = NOW + 10 * 60 * 1000;

function baseInput() {
  return {
    now: NOW,
    proposal: {
      id: 42,
      kind: "trade",
      state: "passed",
      decidedAt: DECIDED_AT,
    },
    quote: {
      takenAt: QUOTED_AT,
      source: "quoter-preflight",
      outUsd: 46.0,
      poolFeesUsd: 0.45,
      slippageUsd: 0.1,
      revertReserveUsd: 0.02,
      gasUsd: 0.02,
      networkFeeUsd: 0.002,
    },
    intent: {
      chainId: EXPECTED_CHAIN_ID,
      notionalUsd: 45,
      tokenIn: CONFIGURED_CHAIN.tokens.cbBTC.address,
      tokenOut: CONFIGURED_CHAIN.tokens.cbZEC.address,
    },
    mainVpRelease: {
      proposalId: 42,
      issuedBy: MAIN_VP,
      expiresAt: RELEASE_EXPIRES,
    },
  };
}

function expectRefuse(name, change, code, includes) {
  const input = baseInput();
  change(input);
  const result = evaluateIntent(input);
  const line = formatIntentDecision(result);
  const oneReason =
    typeof result.reason === "string" &&
    result.reason.trim().length > 0 &&
    result.reason.trim() !== "0" &&
    line.startsWith("REFUSE " + code + ": ") &&
    line.includes(result.reason) &&
    line.split("\n").length === 1 &&
    !Array.isArray(result.reasons);
  const hasText = includes ? String(result.reason).includes(includes) : true;
  check(
    name,
    result.ok === false &&
      result.decision === "REFUSE" &&
      result.reasonCode === code &&
      oneReason &&
      hasText,
    JSON.stringify({ result, line })
  );
}

// 0. Constants are the exact coded rules and match the frozen sources.
const contract = JSON.parse(readFileSync(new URL("../contract.json", import.meta.url), "utf8"));
const caps = {};
for (const row of contract.trading.caps) caps[row.id] = row.value;
const councilSource = readFileSync(new URL("../../honeycomb/council.py", import.meta.url), "utf8");
const tradingDoc = readFileSync(new URL("../TRADING.md", import.meta.url), "utf8");
const designDoc = readFileSync(new URL("../../docs/TRADE-INTENT-EXECUTOR.md", import.meta.url), "utf8");
const gateSource = readFileSync(new URL("../src/intent-gate.js", import.meta.url), "utf8");

check("MIN_EDGE_BPS is 30 and matches contract.json", MIN_EDGE_BPS === 30 && caps.MIN_EDGE_BPS === 30, String(MIN_EDGE_BPS) + " / " + String(caps.MIN_EDGE_BPS));
check("MAX_TRADE_USD is 50 and matches contract.json", MAX_TRADE_USD === 50 && caps.MAX_TRADE_USD === 50, String(MAX_TRADE_USD) + " / " + String(caps.MAX_TRADE_USD));
check(
  "VOTE_WINDOW_MS is 15 minutes and matches council.py",
  VOTE_WINDOW_MS === 15 * 60 * 1000 && /DEFAULT_WINDOW_MINUTES\s*=\s*15\b/.test(councilSource),
  String(VOTE_WINDOW_MS)
);
check("EXPECTED_CHAIN_ID is Base 8453", EXPECTED_CHAIN_ID === 8453 && CONFIGURED_CHAIN.chainId === 8453, String(EXPECTED_CHAIN_ID));
check(
  "TRADING.md names the 15-minute vote window",
  tradingDoc.includes("15-minute") && tradingDoc.includes("VOTE_WINDOW_MS"),
  "TRADING.md is missing the 15-minute vote window"
);
check(
  "the design doc states the coded constants exactly",
  designDoc.includes("MIN_EDGE_BPS = 30") &&
    designDoc.includes("MAX_TRADE_USD = 50") &&
    designDoc.includes("VOTE_WINDOW_MS = 15 * 60 * 1000"),
  "docs/TRADE-INTENT-EXECUTOR.md must hold the exact constant lines"
);
check(
  "the gate source holds no network, signer, key or send text",
  !/fetch\s*\(/.test(gateSource) &&
    !gateSource.includes("eth_") &&
    !gateSource.includes("PRIVATE KEY") &&
    !gateSource.includes("signTransaction") &&
    !gateSource.includes("new Wallet("),
  "intent-gate.js must stay pure and hold no send path"
);

// 1. The one full pass path.
const passed = evaluateIntent(baseInput());
const passedLine = formatIntentDecision(passed);
check(
  "pass: a passed proposal with fresh quote, edge, cap, release and checksums passes",
  passed.ok === true &&
    passed.decision === "PASS" &&
    passed.reasonCode === "OK" &&
    passed.proposalId === 42 &&
    passed.quote.takenAt === QUOTED_AT &&
    passed.quote.source === "quoter-preflight" &&
    passed.netEdgeBps > MIN_EDGE_BPS &&
    passed.notionalUsd === 45 &&
    passed.chainId === 8453,
  JSON.stringify(passed)
);
check(
  "pass: the printed line is PASS and records the quote source",
  passedLine.startsWith("PASS proposal 42") && passedLine.includes("quoter-preflight") && passedLine.includes("net edge"),
  passedLine
);

// 2. Rule (a): council proposal state.
check("refuse: missing proposal is NO_VOTE", evaluateIntent({ ...baseInput(), proposal: undefined }).reasonCode === "NO_VOTE", JSON.stringify(evaluateIntent({ ...baseInput(), proposal: undefined })));
for (const state of ["open", "blocked", "vetoed", "expired"]) {
  expectRefuse(
    "refuse: proposal state " + state + " is NO_VOTE",
    (input) => {
      input.proposal.state = state;
    },
    "NO_VOTE",
    "expected passed"
  );
}
expectRefuse(
  "refuse: a passed code_change proposal is not a trade",
  (input) => {
    input.proposal.kind = "code_change";
  },
  "NO_VOTE",
  "expected trade"
);
expectRefuse(
  "refuse: a passed proposal with no id is NO_VOTE",
  (input) => {
    delete input.proposal.id;
  },
  "NO_VOTE",
  "id is missing"
);

// 3. Rule (b): quote freshness, timestamp and source.
expectRefuse(
  "refuse: missing quote is STALE_QUOTE",
  (input) => {
    input.quote = undefined;
  },
  "STALE_QUOTE",
  "quote is missing"
);
expectRefuse(
  "refuse: missing quote timestamp is MISSING_VALUE",
  (input) => {
    delete input.quote.takenAt;
  },
  "MISSING_VALUE",
  "takenAt"
);
expectRefuse(
  "refuse: missing quote source is MISSING_VALUE",
  (input) => {
    input.quote.source = "   ";
  },
  "MISSING_VALUE",
  "source"
);
expectRefuse(
  "refuse: missing decision time is MISSING_VALUE",
  (input) => {
    delete input.proposal.decidedAt;
  },
  "MISSING_VALUE",
  "decidedAt"
);
expectRefuse(
  "refuse: a quote older than the 15-minute window is STALE_QUOTE",
  (input) => {
    input.quote.takenAt = DECIDED_AT - 16 * 60 * 1000;
  },
  "STALE_QUOTE",
  "VOTE_WINDOW_MS"
);
expectRefuse(
  "refuse: a quote timestamp in the future is STALE_QUOTE",
  (input) => {
    input.quote.takenAt = NOW + 1;
  },
  "STALE_QUOTE",
  "in the future"
);
expectRefuse(
  "refuse: a decision older than the 15-minute vote window is STALE_QUOTE",
  (input) => {
    input.proposal.decidedAt = NOW - 16 * 60 * 1000;
    input.quote.takenAt = input.proposal.decidedAt - 60 * 1000;
  },
  "STALE_QUOTE",
  "VOTE_WINDOW_MS"
);
expectRefuse(
  "refuse: a decision time in the future is STALE_QUOTE",
  (input) => {
    input.proposal.decidedAt = NOW + 1;
  },
  "STALE_QUOTE",
  "in the future"
);

// 4. Rule (c): net edge after all fees and the network fee.
expectRefuse(
  "refuse: net edge below MIN_EDGE_BPS 30 is EDGE_FLOOR",
  (input) => {
    input.quote.outUsd = 45.6;
  },
  "EDGE_FLOOR",
  "MIN_EDGE_BPS 30"
);
expectRefuse(
  "refuse: the network fee is subtracted before the edge floor",
  (input) => {
    input.quote.outUsd = 45.7295;
    input.quote.networkFeeUsd = 0.01;
  },
  "EDGE_FLOOR",
  "MIN_EDGE_BPS 30"
);
expectRefuse(
  "refuse: a missing quote cost is MISSING_VALUE",
  (input) => {
    delete input.quote.gasUsd;
  },
  "MISSING_VALUE",
  "gasUsd"
);
expectRefuse(
  "refuse: a negative quote cost is MISSING_VALUE",
  (input) => {
    input.quote.poolFeesUsd = -0.01;
  },
  "MISSING_VALUE",
  "poolFeesUsd"
);
expectRefuse(
  "refuse: a missing quote output is MISSING_VALUE",
  (input) => {
    delete input.quote.outUsd;
  },
  "MISSING_VALUE",
  "outUsd"
);
expectRefuse(
  "refuse: a zero notional is MISSING_VALUE",
  (input) => {
    input.intent.notionalUsd = 0;
  },
  "MISSING_VALUE",
  "notionalUsd"
);

// 5. Rule (d): the $50 notional cap.
expectRefuse(
  "refuse: notional above MAX_TRADE_USD 50 is AMOUNT_CAP",
  (input) => {
    input.intent.notionalUsd = 51;
    input.quote.outUsd = 52.5;
  },
  "AMOUNT_CAP",
  "MAX_TRADE_USD 50"
);

// 6. Rule (e): the main VP release.
expectRefuse(
  "refuse: missing main VP release is NO_RELEASE",
  (input) => {
    delete input.mainVpRelease;
  },
  "NO_RELEASE",
  "missing"
);
expectRefuse(
  "refuse: a release from another issuer is NO_RELEASE",
  (input) => {
    input.mainVpRelease.issuedBy = "cell-vp";
  },
  "NO_RELEASE",
  "expected \"main-vp\""
);
expectRefuse(
  "refuse: a release for another proposal is NO_RELEASE",
  (input) => {
    input.mainVpRelease.proposalId = 43;
  },
  "NO_RELEASE",
  "expected 42"
);
expectRefuse(
  "refuse: a release with no expiry is NO_RELEASE",
  (input) => {
    delete input.mainVpRelease.expiresAt;
  },
  "NO_RELEASE",
  "expiresAt"
);
expectRefuse(
  "refuse: an expired main VP release is RELEASE_EXPIRED",
  (input) => {
    input.mainVpRelease.expiresAt = NOW;
  },
  "RELEASE_EXPIRED",
  "expired"
);

// 7. Rule (f): chain id and token checksums.
expectRefuse(
  "refuse: wrong chain id is CHAIN_ID",
  (input) => {
    input.intent.chainId = 1;
  },
  "CHAIN_ID",
  "8453"
);
expectRefuse(
  "refuse: lowercase tokenIn is CHECKSUM",
  (input) => {
    input.intent.tokenIn = input.intent.tokenIn.toLowerCase();
  },
  "CHECKSUM",
  "tokenIn"
);
expectRefuse(
  "refuse: a changed tokenOut checksum is CHECKSUM",
  (input) => {
    input.intent.tokenOut = input.intent.tokenOut.slice(0, -1) + "D";
  },
  "CHECKSUM",
  "tokenOut"
);
expectRefuse(
  "refuse: a missing tokenOut is CHECKSUM",
  (input) => {
    delete input.intent.tokenOut;
  },
  "CHECKSUM",
  "tokenOut"
);

// 8. Rule (g): noisy refusal, never zero or empty.
expectRefuse(
  "refuse: missing gate time is MISSING_VALUE",
  (input) => {
    delete input.now;
  },
  "MISSING_VALUE",
  "now"
);
const emptyRefusal = formatIntentDecision({ ok: false, decision: "REFUSE", reasonCode: "", reason: "" });
check(
  "refuse: a blank refusal still prints a loud non-empty reason",
  emptyRefusal === "REFUSE MISSING_VALUE: refusal reason is missing",
  emptyRefusal
);
check(
  "refuse: missing input prints a loud non-empty reason",
  formatIntentDecision(null) === "REFUSE MISSING_VALUE: gate result is missing or empty",
  formatIntentDecision(null)
);
const printed = [];
const printedLine = printIntentDecision(evaluateIntent({ ...baseInput(), proposal: { ...baseInput().proposal, state: "open" } }), (line) => printed.push(line));
check(
  "refuse: printIntentDecision writes exactly one loud line",
  printed.length === 1 &&
    printed[0] === printedLine &&
    printedLine.startsWith("REFUSE NO_VOTE: ") &&
    printedLine !== "0" &&
    printedLine.trim().length > 0,
  JSON.stringify(printed)
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
