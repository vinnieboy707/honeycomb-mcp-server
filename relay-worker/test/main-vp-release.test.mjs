// PURPOSE: Checks for the read-only main VP release loader and its use by the real.
// Checks for the read-only main VP release loader and its use by the real
// intent preflight.
//
//   node test/main-vp-release.test.mjs
//
// One pass fixture and one fixture for each refusal case. The real preflight
// path uses a GET-only fake Supabase and a fake live quote. No real key is used
// and no network call is made.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { formatIntentDecision } from "../src/intent-gate.js";
import { loadMainVpRelease } from "../../scripts/main-vp-release.mjs";
import { runIntentPreflight } from "../../scripts/intent-preflight.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = join(here, "fixtures", "main-vp-release");
const loaderPath = join(here, "..", "..", "scripts", "main-vp-release.mjs");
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

function fromFile(file, extra = {}) {
  return loadMainVpRelease({
    env: { MAIN_VP_RELEASE_FILE: join(fixtureDir, file), ...extra },
    now: NOW,
    chain: "base",
    route: "cbBTC>cbZEC",
  });
}

function expectRefuse(name, result, code, reasonPart) {
  const line = formatIntentDecision(result);
  check(
    name,
    result.ok === false &&
      result.decision === "REFUSE" &&
      result.reasonCode === code &&
      String(result.reason).includes(reasonPart) &&
      line.startsWith("REFUSE " + code + ": ") &&
      line.split("\n").length === 1 &&
      line !== "0",
    JSON.stringify({ result, line })
  );
}

// 1. The one pass path through both sources. Only the three gate fields return.
const passFile = fromFile("pass.json");
check(
  "pass: release file returns exactly the gate release shape",
  passFile.ok === true &&
    JSON.stringify(passFile.release) ===
      JSON.stringify({ proposalId: 42, issuedBy: "main-vp", expiresAt: 1797525600000 }),
  JSON.stringify(passFile)
);
const passEnv = loadMainVpRelease({
  env: {
    MAIN_VP_RELEASE_JSON: JSON.stringify({
      proposalId: 42,
      issuedBy: "main-vp",
      expiresAt: 1797525600000,
      chain: "base",
      route: "cbBTC>cbZEC",
    }),
  },
  now: NOW,
  chain: "base",
  route: "cbBTC>cbZEC",
});
check(
  "pass: release JSON in an environment variable also returns the gate shape",
  passEnv.ok === true && passEnv.release.proposalId === 42 && passEnv.release.expiresAt === 1797525600000,
  JSON.stringify(passEnv)
);

// 2. Source configuration refusals.
expectRefuse(
  "refuse: no release configured is NO_RELEASE_SOURCE",
  loadMainVpRelease({ env: {}, now: NOW, chain: "base", route: "cbBTC>cbZEC" }),
  "NO_RELEASE_SOURCE",
  "no main VP release is configured"
);
expectRefuse(
  "refuse: both release sources set is RELEASE_SOURCE_CONFLICT",
  loadMainVpRelease({
    env: {
      MAIN_VP_RELEASE_FILE: join(fixtureDir, "pass.json"),
      MAIN_VP_RELEASE_JSON: "{}",
    },
    now: NOW,
    chain: "base",
    route: "cbBTC>cbZEC",
  }),
  "RELEASE_SOURCE_CONFLICT",
  "set only one"
);
expectRefuse(
  "refuse: a missing release file is RELEASE_MISSING",
  loadMainVpRelease({
    env: { MAIN_VP_RELEASE_FILE: join(fixtureDir, "does-not-exist.json") },
    now: NOW,
    chain: "base",
    route: "cbBTC>cbZEC",
  }),
  "RELEASE_MISSING",
  "file is missing"
);

// 3. Malformed JSON, wrong shape and wrong fields.
expectRefuse(
  "refuse: invalid JSON is RELEASE_MALFORMED",
  fromFile("malformed.json"),
  "RELEASE_MALFORMED",
  "not valid JSON"
);
expectRefuse(
  "refuse: a JSON array is RELEASE_MALFORMED",
  fromFile("not-object.json"),
  "RELEASE_MALFORMED",
  "must be a JSON object"
);
expectRefuse(
  "refuse: a missing field is RELEASE_MALFORMED",
  fromFile("missing-field.json"),
  "RELEASE_MALFORMED",
  "route is missing"
);
expectRefuse(
  "refuse: a wrong issuer field is RELEASE_MALFORMED",
  fromFile("wrong-fields.json"),
  "RELEASE_MALFORMED",
  'expected "main-vp"'
);
expectRefuse(
  "refuse: an unexpected signed field is RELEASE_MALFORMED, never ignored",
  fromFile("extra-field.json"),
  "RELEASE_MALFORMED",
  "unexpected field"
);

// 4. Target and time refusals.
expectRefuse(
  "refuse: a release for another chain is RELEASE_WRONG_CHAIN",
  fromFile("wrong-chain.json"),
  "RELEASE_WRONG_CHAIN",
  "arbitrum"
);
expectRefuse(
  "refuse: a release for another route is RELEASE_WRONG_ROUTE",
  fromFile("wrong-route.json"),
  "RELEASE_WRONG_ROUTE",
  "WETH>USDC"
);
expectRefuse(
  "refuse: an expired release is RELEASE_EXPIRED",
  fromFile("expired.json"),
  "RELEASE_EXPIRED",
  "expired at"
);
expectRefuse(
  "refuse: expiry at the current time is RELEASE_EXPIRED",
  loadMainVpRelease({
    env: {
      MAIN_VP_RELEASE_JSON: JSON.stringify({
        proposalId: 42,
        issuedBy: "main-vp",
        expiresAt: NOW,
        chain: "base",
        route: "cbBTC>cbZEC",
      }),
    },
    now: NOW,
    chain: "base",
    route: "cbBTC>cbZEC",
  }),
  "RELEASE_EXPIRED",
  "expired at"
);
expectRefuse(
  "refuse: the release chain must match the intent chain",
  loadMainVpRelease({
    env: {
      MAIN_VP_RELEASE_JSON: JSON.stringify({
        proposalId: 42,
        issuedBy: "main-vp",
        expiresAt: 1797525600000,
        chain: "base",
        route: "cbBTC>cbZEC",
      }),
    },
    now: NOW,
    chain: "arbitrum",
    route: "cbBTC>cbZEC",
  }),
  "RELEASE_WRONG_CHAIN",
  "does not match intent chain"
);

// 5. The real preflight uses the loader and keeps the gate rule order.
const serviceKey = "test-service-key-not-real";
function fakeSupabase(closedAt) {
  return async (url, init) => {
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
              proposal_id: 42,
              written_at: "2026-12-17T16:29:00Z",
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
              id: 42,
              kind: "trade",
              state: "passed",
              closed_at: new Date(closedAt).toISOString(),
            },
          ]),
      };
    }
    throw new Error("unexpected URL " + url);
  };
}
const fakeQuote = async () => ({
  quoteOutUsd: 45.55,
  poolFeesUsd: 0.45,
  slippageUsd: 0.1,
  revertUsd: 0.02,
  gasUsd: 0.02,
  l1Usd: 0.002,
});
const baseEnv = { SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_KEY: serviceKey };

const realPass = await runIntentPreflight({
  env: { ...baseEnv, MAIN_VP_RELEASE_FILE: join(fixtureDir, "pass.json") },
  fetchImpl: fakeSupabase(NOW - 60 * 1000),
  nowFn: () => NOW,
  quoteFn: fakeQuote,
});
const marker = "\ninputs:\n";
const markerAt = realPass.output.indexOf(marker);
let realPassInput = null;
try {
  realPassInput = markerAt >= 0 ? JSON.parse(realPass.output.slice(markerAt + marker.length)) : null;
} catch {
  realPassInput = null;
}
check(
  "real preflight: a configured release file reaches PASS and gate shape stays exact",
  realPass.exitCode === 0 &&
    realPass.output.startsWith("PASS proposal 42") &&
    Boolean(realPassInput) &&
    JSON.stringify(realPassInput.mainVpRelease) ===
      JSON.stringify({ proposalId: 42, issuedBy: "main-vp", expiresAt: 1797525600000 }),
  JSON.stringify({ realPass, realPassInput })
);

const realNoSource = await runIntentPreflight({
  env: baseEnv,
  fetchImpl: fakeSupabase(NOW - 60 * 1000),
  nowFn: () => NOW,
  quoteFn: fakeQuote,
});
check(
  "real preflight: no release source is REFUSE NO_RELEASE_SOURCE, exit 1",
  realNoSource.exitCode === 1 &&
    realNoSource.output.startsWith("REFUSE NO_RELEASE_SOURCE: no main VP release is configured") &&
    realNoSource.output.trim().split("\n").length === 1,
  JSON.stringify(realNoSource)
);

const realExpired = await runIntentPreflight({
  env: { ...baseEnv, MAIN_VP_RELEASE_FILE: join(fixtureDir, "expired.json") },
  fetchImpl: fakeSupabase(NOW - 60 * 1000),
  nowFn: () => NOW,
  quoteFn: fakeQuote,
});
check(
  "real preflight: an expired release file is REFUSE RELEASE_EXPIRED, exit 1",
  realExpired.exitCode === 1 &&
    realExpired.output.startsWith("REFUSE RELEASE_EXPIRED: main VP release expired at "),
  JSON.stringify(realExpired)
);

const realWrongChain = await runIntentPreflight({
  env: { ...baseEnv, MAIN_VP_RELEASE_FILE: join(fixtureDir, "wrong-chain.json") },
  fetchImpl: fakeSupabase(NOW - 60 * 1000),
  nowFn: () => NOW,
  quoteFn: fakeQuote,
});
check(
  "real preflight: a release for another chain is REFUSE RELEASE_WRONG_CHAIN",
  realWrongChain.exitCode === 1 &&
    realWrongChain.output.startsWith("REFUSE RELEASE_WRONG_CHAIN: main VP release chain is "),
  JSON.stringify(realWrongChain)
);

const realStale = await runIntentPreflight({
  env: baseEnv,
  fetchImpl: fakeSupabase(NOW - 16 * 60 * 1000),
  nowFn: () => NOW,
  quoteFn: fakeQuote,
});
check(
  "real preflight: an earlier gate refusal still wins over a missing release source",
  realStale.exitCode === 1 &&
    realStale.output.startsWith("REFUSE STALE_QUOTE: proposal decision is "),
  JSON.stringify(realStale)
);

// 6. Source guard: the loader only reads a local file or env value.
const loaderSource = readFileSync(loaderPath, "utf8");
check(
  "the release loader has no network, write, signer, key or send path",
  !/\bfetch\s*\(/.test(loaderSource) &&
    !/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(loaderSource) &&
    !/writeFile|appendFile/.test(loaderSource) &&
    !/\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(loaderSource) &&
    !loaderSource.includes("eth_sendRawTransaction") &&
    !loaderSource.includes("signTransaction") &&
    !loaderSource.includes("PRIVATE KEY") &&
    !loaderSource.includes("new Wallet(") &&
    !loaderSource.includes("service_role"),
  "main-vp-release.mjs must only read a local source"
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
