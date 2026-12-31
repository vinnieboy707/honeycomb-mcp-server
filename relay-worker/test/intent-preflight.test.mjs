// PURPOSE: Checks for the read-only intent preflight script.
// Checks for the read-only intent preflight script.
//
//   node test/intent-preflight.test.mjs
//
// The fixtures cover every refusal code and one pass. The real Supabase path is
// checked with a fake fetch that allows GET only. No real key is used.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  mapPreflightQuote,
  runIntentPreflight,
} from "../../scripts/intent-preflight.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, "..", "..", "scripts", "intent-preflight.mjs");
const fixtureDir = join(here, "fixtures", "intent-preflight");
const NOW = 1797525000000;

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

function runCli(args) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    env: { ...process.env, SUPABASE_URL: "", SUPABASE_SERVICE_KEY: "" },
  });
}

function firstLine(text) {
  return String(text || "").trim().split("\n")[0].trim();
}

const refusalFixtures = [
  ["no-vote.json", "NO_VOTE", "proposal state is"],
  ["stale-quote.json", "STALE_QUOTE", "quote is"],
  ["stale-decision.json", "STALE_QUOTE", "proposal decision is"],
  ["missing-value.json", "MISSING_VALUE", "gasUsd"],
  ["edge-floor.json", "EDGE_FLOOR", "MIN_EDGE_BPS 30"],
  ["amount-cap.json", "AMOUNT_CAP", "MAX_TRADE_USD 50"],
  ["no-release.json", "NO_RELEASE", "main VP release is missing"],
  ["release-expired.json", "RELEASE_EXPIRED", "expired"],
  ["chain-id.json", "CHAIN_ID", "8453"],
  ["checksum.json", "CHECKSUM", "tokenOut"],
];

for (const [file, code, reasonPart] of refusalFixtures) {
  const result = runCli(["--fixture", join(fixtureDir, file)]);
  const line = firstLine(result.stdout);
  check(
    "fixture " + file + " is REFUSE " + code + " with exit 1",
    result.status === 1 &&
      line.startsWith("REFUSE " + code + ": ") &&
      line.includes(reasonPart) &&
      line !== "0" &&
      result.stdout.trim().split("\n").length === 1,
    JSON.stringify({ status: result.status, stdout: result.stdout, stderr: result.stderr })
  );
}

// One pass path prints all gate inputs.
const passRun = runCli(["--fixture", join(fixtureDir, "pass.json")]);
const passOutput = String(passRun.stdout || "");
const marker = "inputs:\n";
const markerAt = passOutput.indexOf(marker);
let passInput = null;
try {
  passInput = markerAt >= 0 ? JSON.parse(passOutput.slice(markerAt + marker.length)) : null;
} catch {
  passInput = null;
}
check(
  "fixture pass.json is PASS with exit 0",
  passRun.status === 0 &&
    firstLine(passOutput).startsWith("PASS proposal 42") &&
    firstLine(passOutput).includes("quoter-preflight") &&
    firstLine(passOutput).includes("net edge"),
  JSON.stringify({ status: passRun.status, stdout: passOutput, stderr: passRun.stderr })
);
check(
  "fixture pass.json prints all gate inputs",
  Boolean(passInput) &&
    passInput.now === NOW &&
    passInput.proposal.id === 42 &&
    passInput.proposal.state === "passed" &&
    passInput.proposal.kind === "trade" &&
    passInput.proposal.decidedAt === NOW - 5 * 60 * 1000 &&
    passInput.quote.takenAt === NOW - 60 * 1000 &&
    passInput.quote.source === "quoter-preflight" &&
    passInput.quote.outUsd === 46 &&
    passInput.quote.poolFeesUsd === 0.45 &&
    passInput.quote.slippageUsd === 0.1 &&
    passInput.quote.revertReserveUsd === 0.02 &&
    passInput.quote.gasUsd === 0.02 &&
    passInput.quote.networkFeeUsd === 0.002 &&
    passInput.intent.chainId === 8453 &&
    passInput.intent.notionalUsd === 45 &&
    passInput.intent.tokenIn === "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf" &&
    passInput.intent.tokenOut === "0xB2000000000000000000008501b13360000cb2EC" &&
    passInput.mainVpRelease.proposalId === 42 &&
    passInput.mainVpRelease.issuedBy === "main-vp" &&
    passInput.mainVpRelease.expiresAt === 1797525600000,
  JSON.stringify(passInput)
);

// A fixture with no quote must call the live quote function at run time.
let quoteAmountSeen = null;
const liveRun = await runIntentPreflight({
  fixturePath: join(fixtureDir, "live-quote.json"),
  nowFn: () => NOW,
  quoteFn: async (options) => {
    quoteAmountSeen = options.amountUsd;
    return {
      quoteOutUsd: 45.55,
      poolFeesUsd: 0.45,
      slippageUsd: 0.1,
      revertUsd: 0.02,
      gasUsd: 0.02,
      l1Usd: 0.002,
    };
  },
});
check(
  "fixture without a quote fetches the live quote and passes",
  liveRun.exitCode === 0 &&
    liveRun.output.startsWith("PASS proposal 42") &&
    quoteAmountSeen === 45 &&
    liveRun.output.includes('"source": "quoter-preflight"') &&
    liveRun.output.includes('"outUsd": 46'),
  JSON.stringify({ liveRun, quoteAmountSeen })
);

// Quote read failure is FAILED with its reason, never zero.
const quoteFail = await runIntentPreflight({
  fixturePath: join(fixtureDir, "live-quote.json"),
  nowFn: () => NOW,
  quoteFn: async () => {
    throw new Error("RPC read failed for test");
  },
});
check(
  "quote read failure prints FAILED with the reason and exit 1",
  quoteFail.exitCode === 1 &&
    quoteFail.output === "FAILED quote read failed: RPC read failed for test" &&
    quoteFail.output !== "0",
  JSON.stringify(quoteFail)
);

const badQuote = await runIntentPreflight({
  fixturePath: join(fixtureDir, "live-quote.json"),
  nowFn: () => NOW,
  quoteFn: async () => ({
    quoteOutUsd: 0,
    poolFeesUsd: 0.45,
    slippageUsd: 0.1,
    revertUsd: 0.02,
    gasUsd: 0.02,
    l1Usd: 0.002,
  }),
});
check(
  "a zero quote output is FAILED, never zero",
  badQuote.exitCode === 1 &&
    badQuote.output.startsWith("FAILED quote read failed: ") &&
    badQuote.output.includes("quoteOutUsd") &&
    badQuote.output !== "0",
  JSON.stringify(badQuote)
);

// Quote mapping adds the pool fee back once, so the gate subtracts it once.
const mapped = mapPreflightQuote(
  {
    quoteOutUsd: 46.5,
    poolFeesUsd: 0.67,
    slippageUsd: 0.1395,
    revertUsd: 0.022,
    gasUsd: 0.02,
    l1Usd: 0.002,
  },
  NOW
);
check(
  "quote mapping keeps every cost and adds pool fees back once",
  mapped.takenAt === NOW &&
    mapped.source === "quoter-preflight" &&
    Math.abs(mapped.outUsd - 47.17) < 1e-9 &&
    mapped.poolFeesUsd === 0.67 &&
    mapped.slippageUsd === 0.1395 &&
    mapped.revertReserveUsd === 0.022 &&
    mapped.gasUsd === 0.02 &&
    mapped.networkFeeUsd === 0.002,
  JSON.stringify(mapped)
);

// Supabase read path: GET only, newest intent row, matching proposal, no write.
const serviceKey = "test-service-key-not-real";
const calls = [];
const fakeFetch = async (url, init) => {
  calls.push({ url, method: init.method, headers: init.headers });
  if (init.method !== "GET") throw new Error("write method used: " + init.method);
  if (url.includes("/rest/v1/chain_trade_intents?")) {
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify([
          {
            trade_hash: "fixturehash",
            chain: "base",
            target: "0xb2000000000000000000008501b13360000cb2ec",
            amount_usd: "45.00",
            route: "cbBTC>cbZEC",
            price_at_proposal: "746.68",
            state: "proposed",
            proposal_id: 5,
            written_at: "2026-12-12T11:41:23.853094+00:00",
          },
        ]),
    };
  }
  if (url.includes("/rest/v1/council_proposals?")) {
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify([
          {
            id: 5,
            kind: "trade",
            state: "passed",
            closed_at: new Date(NOW - 60 * 1000).toISOString(),
          },
        ]),
    };
  }
  throw new Error("unexpected URL " + url);
};
const readRun = await runIntentPreflight({
  env: { SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_KEY: serviceKey },
  fetchImpl: fakeFetch,
  nowFn: () => NOW,
  quoteFn: async () => ({
    quoteOutUsd: 45.55,
    poolFeesUsd: 0.45,
    slippageUsd: 0.1,
    revertUsd: 0.02,
    gasUsd: 0.02,
    l1Usd: 0.002,
  }),
});
check(
  "Supabase mode reads newest intent and its proposal with GET only",
  readRun.exitCode === 1 &&
    readRun.output.startsWith("REFUSE NO_RELEASE_SOURCE: ") &&
    readRun.output.includes("no main VP release is configured") &&
    calls.length === 2 &&
    calls.every((call) => call.method === "GET") &&
    calls[0].url.includes("chain_trade_intents?select=*&order=written_at.desc&limit=1") &&
    calls[1].url.includes("council_proposals?select=*&id=eq.5&limit=1") &&
    calls.every((call) => call.headers.apikey === serviceKey) &&
    !readRun.output.includes(serviceKey),
  JSON.stringify({ readRun, calls: calls.map((call) => ({ url: call.url, method: call.method })) })
);

// A Supabase error redacts the key and fails closed.
const keyErrorRun = await runIntentPreflight({
  env: { SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_KEY: serviceKey },
  fetchImpl: async () => ({
    ok: false,
    status: 401,
    text: async () => "bad key " + serviceKey,
  }),
  nowFn: () => NOW,
});
check(
  "a Supabase error hides the key and prints FAILED with exit 1",
  keyErrorRun.exitCode === 1 &&
    keyErrorRun.output.startsWith("FAILED supabase read failed: HTTP 401: ") &&
    keyErrorRun.output.includes("[redacted]") &&
    !keyErrorRun.output.includes(serviceKey),
  JSON.stringify(keyErrorRun)
);

// A missing row is a failed read, never an empty pass or zero.
const emptyRun = await runIntentPreflight({
  env: { SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_KEY: serviceKey },
  fetchImpl: async () => ({ ok: true, status: 200, text: async () => "[]" }),
  nowFn: () => NOW,
});
check(
  "an empty chain_trade_intents read is FAILED, never zero",
  emptyRun.exitCode === 1 &&
    emptyRun.output === "FAILED supabase read failed: no row in chain_trade_intents",
  JSON.stringify(emptyRun)
);

const noEnvRun = await runIntentPreflight({
  env: {},
  fetchImpl: async () => {
    throw new Error("should not be called");
  },
  nowFn: () => NOW,
});
check(
  "missing SUPABASE_URL is FAILED with exit 1",
  noEnvRun.exitCode === 1 && noEnvRun.output === "FAILED SUPABASE_URL is not set",
  JSON.stringify(noEnvRun)
);

const noKeyRun = await runIntentPreflight({
  env: { SUPABASE_URL: "https://project.example.test" },
  fetchImpl: async () => {
    throw new Error("should not be called");
  },
  nowFn: () => NOW,
});
check(
  "missing SUPABASE_SERVICE_KEY is FAILED with exit 1",
  noKeyRun.exitCode === 1 && noKeyRun.output === "FAILED SUPABASE_SERVICE_KEY is not set",
  JSON.stringify(noKeyRun)
);

// Source guard: no Supabase write, no signer, no send, and no stored price use.
const source = readFileSync(scriptPath, "utf8");
check(
  "the preflight script has no write, signer, key or send path",
  !/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(source) &&
    !/\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(source) &&
    !source.includes("eth_sendRawTransaction") &&
    !source.includes("signTransaction") &&
    !source.includes("PRIVATE KEY") &&
    !source.includes("new Wallet("),
  "intent-preflight.mjs must only read"
);
check(
  "the preflight script never reads a stored price field",
  !source.includes("price_at_proposal") && !source.includes("candle_ts"),
  "intent-preflight.mjs must fetch a fresh quote, not a stored price"
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
