// PURPOSE: Pure trade-intent gate. No I/O, no network, no key, no signer, no send.
// Pure trade-intent gate. No I/O, no network, no key, no signer, no send.
//
// The gate answers one question: may a passed council proposal advance to a
// real trade? It refuses unless every rule passes and returns exactly one
// reason for the first rule that fails. See docs/TRADE-INTENT-EXECUTOR.md.

export const MIN_EDGE_BPS = 30;
export const MAX_TRADE_USD = 50;
export const VOTE_WINDOW_MS = 15 * 60 * 1000;
export const EXPECTED_CHAIN_ID = 8453;
export const MAIN_VP = "main-vp";

export const CONFIGURED_CHAIN = Object.freeze({
  name: "base",
  chainId: EXPECTED_CHAIN_ID,
  tokens: Object.freeze({
    cbBTC: Object.freeze({
      symbol: "cbBTC",
      address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
      decimals: 8,
    }),
    cbZEC: Object.freeze({
      symbol: "cbZEC",
      address: "0xB2000000000000000000008501b13360000cb2EC",
      decimals: 8,
    }),
    USDC: Object.freeze({
      symbol: "USDC",
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      decimals: 6,
    }),
    WETH: Object.freeze({
      symbol: "WETH",
      address: "0x4200000000000000000000000000000000000006",
      decimals: 18,
    }),
  }),
});

const COST_FIELDS = [
  "poolFeesUsd",
  "slippageUsd",
  "revertReserveUsd",
  "gasUsd",
  "networkFeeUsd",
];

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function show(value) {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (typeof value === "string") {
    return value.trim() === "" ? "empty" : JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function refuse(code, reason) {
  return {
    ok: false,
    decision: "REFUSE",
    reasonCode: code,
    reason: reason || "refusal reason is missing",
  };
}

function configuredTokenAddresses() {
  return Object.values(CONFIGURED_CHAIN.tokens).map((token) => token.address);
}

export function netEdgeBps(notionalUsd, outUsd, costs) {
  const totalCostsUsd = COST_FIELDS.reduce((sum, field) => sum + costs[field], 0);
  const netUsd = outUsd - notionalUsd - totalCostsUsd;
  return {
    totalCostsUsd,
    netUsd,
    netEdgeBps: notionalUsd > 0 ? (netUsd / notionalUsd) * 10000 : null,
  };
}

export function evaluateIntent(input) {
  if (!input || typeof input !== "object") {
    return refuse("MISSING_VALUE", "intent gate input is missing");
  }

  const { now, proposal, quote, intent, mainVpRelease } = input;

  if (!isNumber(now) || now <= 0) {
    return refuse("MISSING_VALUE", "gate time now must be epoch milliseconds above 0");
  }

  // (a) The council proposal must be a passed trade proposal.
  if (!proposal || typeof proposal !== "object") {
    return refuse("NO_VOTE", "council proposal is missing");
  }
  if (proposal.state !== "passed") {
    return refuse("NO_VOTE", `proposal state is ${show(proposal.state)}, expected passed`);
  }
  if (proposal.kind !== "trade") {
    return refuse("NO_VOTE", `proposal kind is ${show(proposal.kind)}, expected trade`);
  }
  if (proposal.id === undefined || proposal.id === null || proposal.id === "") {
    return refuse("NO_VOTE", "passed proposal id is missing");
  }

  // (b) The quote must be fresh, taken within the vote window of the decision,
  // with both its timestamp and source recorded.
  if (!quote || typeof quote !== "object") {
    return refuse("STALE_QUOTE", "quote is missing");
  }
  if (!isNumber(quote.takenAt) || quote.takenAt <= 0) {
    return refuse(
      "MISSING_VALUE",
      `quote timestamp takenAt must be epoch milliseconds above 0, saw ${show(quote.takenAt)}`
    );
  }
  if (typeof quote.source !== "string" || quote.source.trim() === "") {
    return refuse("MISSING_VALUE", `quote source is missing, saw ${show(quote.source)}`);
  }
  if (!isNumber(proposal.decidedAt) || proposal.decidedAt <= 0) {
    return refuse(
      "MISSING_VALUE",
      `proposal decision time decidedAt must be epoch milliseconds above 0, saw ${show(proposal.decidedAt)}`
    );
  }
  if (proposal.decidedAt > now) {
    return refuse("STALE_QUOTE", `proposal decision is ${proposal.decidedAt - now} ms in the future`);
  }
  const decisionAgeMs = now - proposal.decidedAt;
  if (decisionAgeMs > VOTE_WINDOW_MS) {
    return refuse(
      "STALE_QUOTE",
      `proposal decision is ${decisionAgeMs} ms old, above VOTE_WINDOW_MS ${VOTE_WINDOW_MS} ms`
    );
  }
  if (quote.takenAt > now) {
    return refuse("STALE_QUOTE", `quote timestamp is ${quote.takenAt - now} ms in the future`);
  }
  const quoteAgeMs = now - quote.takenAt;
  if (quoteAgeMs > VOTE_WINDOW_MS) {
    return refuse(
      "STALE_QUOTE",
      `quote is ${quoteAgeMs} ms old, above VOTE_WINDOW_MS ${VOTE_WINDOW_MS} ms`
    );
  }
  const decisionGapMs = Math.abs(proposal.decidedAt - quote.takenAt);
  if (decisionGapMs > VOTE_WINDOW_MS) {
    return refuse(
      "STALE_QUOTE",
      `quote was taken ${decisionGapMs} ms from the decision, above VOTE_WINDOW_MS ${VOTE_WINDOW_MS} ms`
    );
  }

  // (c) Net edge after all fees and the network fee must clear MIN_EDGE_BPS.
  if (!intent || typeof intent !== "object") {
    return refuse("MISSING_VALUE", "trade intent is missing");
  }
  const notionalUsd = intent.notionalUsd;
  if (!isNumber(notionalUsd) || notionalUsd <= 0) {
    return refuse(
      "MISSING_VALUE",
      `trade notionalUsd must be a finite number above 0, saw ${show(notionalUsd)}`
    );
  }
  if (!isNumber(quote.outUsd) || quote.outUsd <= 0) {
    return refuse(
      "MISSING_VALUE",
      `quote output outUsd must be a finite number above 0, saw ${show(quote.outUsd)}`
    );
  }
  for (const field of COST_FIELDS) {
    if (!isNumber(quote[field]) || quote[field] < 0) {
      return refuse(
        "MISSING_VALUE",
        `quote.${field} must be a finite number of 0 or more, saw ${show(quote[field])}`
      );
    }
  }
  const edge = netEdgeBps(notionalUsd, quote.outUsd, quote);
  if (edge.netEdgeBps < MIN_EDGE_BPS) {
    return refuse(
      "EDGE_FLOOR",
      `net edge ${edge.netEdgeBps.toFixed(2)} bps after $${edge.totalCostsUsd.toFixed(3)} costs ` +
        `is below MIN_EDGE_BPS ${MIN_EDGE_BPS}`
    );
  }

  // (d) The notional must be within the $50 cap.
  if (notionalUsd > MAX_TRADE_USD) {
    return refuse(
      "AMOUNT_CAP",
      `trade notional $${notionalUsd.toFixed(2)} is above MAX_TRADE_USD ${MAX_TRADE_USD}`
    );
  }

  // (e) The main VP release must be present, for this proposal, and unexpired.
  if (!mainVpRelease || typeof mainVpRelease !== "object") {
    return refuse("NO_RELEASE", "main VP release is missing");
  }
  if (mainVpRelease.issuedBy !== MAIN_VP) {
    return refuse(
      "NO_RELEASE",
      `main VP release issuer is ${show(mainVpRelease.issuedBy)}, expected ${show(MAIN_VP)}`
    );
  }
  if (mainVpRelease.proposalId !== proposal.id) {
    return refuse(
      "NO_RELEASE",
      `main VP release is for proposal ${show(mainVpRelease.proposalId)}, expected ${show(proposal.id)}`
    );
  }
  if (!isNumber(mainVpRelease.expiresAt) || mainVpRelease.expiresAt <= 0) {
    return refuse(
      "NO_RELEASE",
      `main VP release expiry expiresAt must be epoch milliseconds above 0, saw ${show(mainVpRelease.expiresAt)}`
    );
  }
  if (mainVpRelease.expiresAt <= now) {
    return refuse(
      "RELEASE_EXPIRED",
      `main VP release expired at ${mainVpRelease.expiresAt} ms, gate time is ${now} ms`
    );
  }

  // (f) Chain id and token checksums must match the configured Base chain.
  if (intent.chainId !== EXPECTED_CHAIN_ID) {
    return refuse(
      "CHAIN_ID",
      `chain id ${show(intent.chainId)} does not match configured chain ${EXPECTED_CHAIN_ID}`
    );
  }
  const allowedAddresses = configuredTokenAddresses();
  if (typeof intent.tokenIn !== "string" || !allowedAddresses.includes(intent.tokenIn)) {
    return refuse(
      "CHECKSUM",
      `tokenIn ${show(intent.tokenIn)} is not a configured Base checksum address`
    );
  }
  if (typeof intent.tokenOut !== "string" || !allowedAddresses.includes(intent.tokenOut)) {
    return refuse(
      "CHECKSUM",
      `tokenOut ${show(intent.tokenOut)} is not a configured Base checksum address`
    );
  }

  return {
    ok: true,
    decision: "PASS",
    reasonCode: "OK",
    reason: "all trade-intent gate rules passed",
    proposalId: proposal.id,
    quote: {
      takenAt: quote.takenAt,
      source: quote.source.trim(),
    },
    notionalUsd,
    costs: {
      ...Object.fromEntries(COST_FIELDS.map((field) => [field, quote[field]])),
      totalCostsUsd: edge.totalCostsUsd,
    },
    netUsd: edge.netUsd,
    netEdgeBps: edge.netEdgeBps,
    chainId: intent.chainId,
    tokenIn: intent.tokenIn,
    tokenOut: intent.tokenOut,
    release: {
      proposalId: mainVpRelease.proposalId,
      issuedBy: mainVpRelease.issuedBy,
      expiresAt: mainVpRelease.expiresAt,
    },
  };
}

export function formatIntentDecision(result) {
  if (!result || typeof result !== "object") {
    return "REFUSE MISSING_VALUE: gate result is missing or empty";
  }
  if (result.ok === true && result.decision === "PASS") {
    const edge = isNumber(result.netEdgeBps) ? result.netEdgeBps.toFixed(2) + " bps" : "edge missing";
    const source = result.quote && result.quote.source ? result.quote.source : "source missing";
    return (
      `PASS proposal ${result.proposalId} ${result.tokenIn}>${result.tokenOut} ` +
      `$${Number(result.notionalUsd).toFixed(2)} net edge ${edge} quote ${source}`
    );
  }
  const code =
    typeof result.reasonCode === "string" && result.reasonCode.trim()
      ? result.reasonCode.trim()
      : "MISSING_VALUE";
  const reason =
    typeof result.reason === "string" && result.reason.trim()
      ? result.reason.trim()
      : "refusal reason is missing";
  return `REFUSE ${code}: ${reason}`;
}

export function printIntentDecision(result, log = console.log) {
  if (typeof log !== "function") {
    throw new Error("intent gate printer must be a function");
  }
  const line = formatIntentDecision(result);
  log(line);
  return line;
}
