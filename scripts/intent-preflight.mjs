// PURPOSE: Operator script that runs intent preflight for honeycomb-mcp-server.
// Read-only trade-intent preflight. No Supabase write, no signer, no send.
//
// Run:
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... MAIN_VP_RELEASE_FILE=/path/to/release.json node scripts/intent-preflight.mjs
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... MAIN_VP_RELEASE_JSON='<record>' node scripts/intent-preflight.mjs
//   node scripts/intent-preflight.mjs --fixture relay-worker/test/fixtures/intent-preflight/pass.json
//
// The real mode reads the newest public.chain_trade_intents row and its
// public.council_proposals row with GET only. It fetches a fresh quote through
// relay-worker/scripts/quoter-preflight.mjs at run time and loads the main VP
// release through scripts/main-vp-release.mjs. It never reads a stored price
// from the intent row. The pure gate in relay-worker/src/intent-gate.js makes
// the decision.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  CONFIGURED_CHAIN,
  EXPECTED_CHAIN_ID,
  evaluateIntent,
  formatIntentDecision,
} from "../relay-worker/src/intent-gate.js";
import { loadMainVpRelease } from "./main-vp-release.mjs";
import { runPreflight } from "../relay-worker/scripts/quoter-preflight.mjs";

function messageOf(error) {
  if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  const text = error === undefined || error === null ? "" : String(error).trim();
  return text || "unknown failure";
}

function redact(text, key) {
  const raw = String(text === undefined || text === null ? "" : text).trim() || "unknown failure";
  const clean = key ? raw.split(key).join("[redacted]") : raw;
  return clean.replace(/\s+/g, " ").slice(0, 500);
}

function timeMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function readSupabaseConfig(env = {}) {
  const rawUrl = String(env.SUPABASE_URL || "").trim();
  const key = String(env.SUPABASE_SERVICE_KEY || "").trim();
  if (!rawUrl) throw new Error("SUPABASE_URL is not set");
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`SUPABASE_URL is not a URL (got ${rawUrl.length} characters)`);
  }
  if (parsed.protocol !== "https:") throw new Error("SUPABASE_URL must be https");
  if (!key) throw new Error("SUPABASE_SERVICE_KEY is not set");
  return { url: parsed.origin, key };
}

async function supabaseGet(path, config, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(`${config.url}/rest/v1/${path}`, {
      method: "GET",
      headers: {
        apikey: config.key,
        authorization: `Bearer ${config.key}`,
        accept: "application/json",
      },
    });
  } catch (error) {
    throw new Error(`request failed: ${messageOf(error)}`);
  }
  let body = "";
  try {
    body = await response.text();
  } catch (error) {
    throw new Error(`response read failed: ${messageOf(error)}`);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${body.slice(0, 240)}`);
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error("response was not JSON");
  }
  if (!Array.isArray(data)) throw new Error("response was not a JSON array");
  return data;
}

export function loadFixture(filePath) {
  let text;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    throw new Error(`fixture read failed: ${messageOf(error)}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`fixture read failed: ${messageOf(error)}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("fixture read failed: fixture must be a JSON object");
  }
  return data;
}

function tokenFromRoutePart(part) {
  const raw = String(part === undefined || part === null ? "" : part).trim();
  const token = CONFIGURED_CHAIN.tokens[raw];
  return token ? token.address : raw;
}

function chainIdFromRow(chain) {
  const text = String(chain === undefined || chain === null ? "" : chain).trim();
  return text.toLowerCase() === "base" ? EXPECTED_CHAIN_ID : text || undefined;
}

function normalizedQuote(quote) {
  if (!quote || typeof quote !== "object" || Array.isArray(quote)) return quote;
  const copy = { ...quote };
  if (copy.takenAt !== undefined) copy.takenAt = timeMs(copy.takenAt) ?? copy.takenAt;
  return copy;
}

export function buildGateInput({ now, intentRow, proposalRow, quote, release }) {
  const route = String(intentRow && intentRow.route !== undefined && intentRow.route !== null
    ? intentRow.route
    : "");
  const parts = route.split(">");
  const tokenIn = parts.length === 2 ? tokenFromRoutePart(parts[0]) : undefined;
  const tokenOut = parts.length === 2 ? tokenFromRoutePart(parts[1]) : undefined;
  const proposal = proposalRow && typeof proposalRow === "object"
    ? {
        id: proposalRow.id,
        kind: proposalRow.kind,
        state: proposalRow.state,
        decidedAt: timeMs(proposalRow.closed_at),
      }
    : undefined;
  return {
    now,
    proposal,
    quote: normalizedQuote(quote),
    intent: {
      chainId: chainIdFromRow(intentRow && intentRow.chain),
      notionalUsd: Number(intentRow && intentRow.amount_usd),
      tokenIn,
      tokenOut,
    },
    mainVpRelease: release && typeof release === "object" ? release : undefined,
  };
}

// The router quote already includes the pool fee, so add the fee back once.
// The gate then subtracts poolFeesUsd, slippage, revert reserve, gas and the
// network fee, each exactly once. This keeps the same net edge as the quoter
// preflight and does not double-count the pool fee.
export function mapPreflightQuote(preflight, takenAt) {
  if (!preflight || typeof preflight !== "object" || Array.isArray(preflight)) {
    throw new Error("quote read failed: quoter preflight returned no data");
  }
  const fields = ["quoteOutUsd", "poolFeesUsd", "slippageUsd", "revertUsd", "gasUsd", "l1Usd"];
  const values = {};
  for (const field of fields) {
    const value = Number(preflight[field]);
    if (!Number.isFinite(value)) {
      throw new Error(`quote read failed: quoter preflight returned invalid ${field}`);
    }
    values[field] = value;
  }
  if (!(values.quoteOutUsd > 0)) {
    throw new Error("quote read failed: quoter preflight returned non-positive quoteOutUsd");
  }
  for (const field of ["poolFeesUsd", "slippageUsd", "revertUsd", "gasUsd", "l1Usd"]) {
    if (values[field] < 0) {
      throw new Error(`quote read failed: quoter preflight returned negative ${field}`);
    }
  }
  if (!Number.isFinite(takenAt) || takenAt <= 0) {
    throw new Error("quote read failed: quote timestamp is invalid");
  }
  return {
    takenAt,
    source: "quoter-preflight",
    outUsd: values.quoteOutUsd + values.poolFeesUsd,
    poolFeesUsd: values.poolFeesUsd,
    slippageUsd: values.slippageUsd,
    revertReserveUsd: values.revertUsd,
    gasUsd: values.gasUsd,
    networkFeeUsd: values.l1Usd,
  };
}

export async function runIntentPreflight(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const quoteFn = options.quoteFn || runPreflight;
  const nowFn = options.nowFn || (() => Date.now());
  const redactKey = String(env.SUPABASE_SERVICE_KEY || "").trim();

  try {
    let fixture = null;
    if (options.fixturePath) fixture = loadFixture(options.fixturePath);

    let intentRow;
    let proposalRow;
    if (fixture) {
      intentRow = fixture.intent;
      proposalRow = fixture.proposal;
    } else {
      const config = readSupabaseConfig(env);
      try {
        const intents = await supabaseGet(
          "chain_trade_intents?select=*&order=written_at.desc&limit=1",
          config,
          fetchImpl
        );
        if (intents.length === 0) throw new Error("no row in chain_trade_intents");
        intentRow = intents[0];
        const proposalId = intentRow && intentRow.proposal_id;
        if (proposalId === undefined || proposalId === null) {
          proposalRow = null;
        } else {
          const proposals = await supabaseGet(
            `council_proposals?select=*&id=eq.${encodeURIComponent(String(proposalId))}&limit=1`,
            config,
            fetchImpl
          );
          proposalRow = proposals[0] || null;
        }
      } catch (error) {
        throw new Error(`supabase read failed: ${messageOf(error)}`);
      }
    }

    const fixtureNow = fixture && fixture.now !== undefined ? timeMs(fixture.now) : undefined;
    if (fixture && fixture.now !== undefined && fixtureNow === undefined) {
      throw new Error("fixture read failed: fixture now is not a valid time");
    }

    const amountUsd = Number(intentRow && intentRow.amount_usd);
    let quote;
    if (fixture && fixture.quote && typeof fixture.quote === "object") {
      quote = normalizedQuote(fixture.quote);
    } else {
      if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
        throw new Error("quote read failed: trade amount_usd must be above 0");
      }
      let preflight;
      try {
        preflight = await quoteFn({ amountUsd });
      } catch (error) {
        throw new Error(`quote read failed: ${messageOf(error)}`);
      }
      const takenAt = nowFn();
      if (!Number.isFinite(takenAt) || takenAt <= 0) {
        throw new Error("quote read failed: clock returned an invalid time");
      }
      quote = mapPreflightQuote(preflight, takenAt);
    }

    const gateNow = fixtureNow !== undefined ? fixtureNow : nowFn();
    let release;
    let releaseFailure = null;
    if (fixture) {
      release = fixture.mainVpRelease || fixture.release;
    } else {
      const loaded = loadMainVpRelease({
        env,
        now: gateNow,
        chain: intentRow && intentRow.chain,
        route: intentRow && intentRow.route,
      });
      if (loaded.ok === true) release = loaded.release;
      else releaseFailure = loaded;
    }
    const input = buildGateInput({ now: gateNow, intentRow, proposalRow, quote, release });
    const result = evaluateIntent(input);
    if (result.ok === true && result.decision === "PASS") {
      return {
        exitCode: 0,
        output: `${formatIntentDecision(result)}\ninputs:\n${JSON.stringify(input, null, 2)}`,
      };
    }
    // Keep the gate rule order. A release loader refusal is reported only when
    // the gate reaches its release rule; an earlier vote or quote refusal wins.
    if (releaseFailure && result.reasonCode === "NO_RELEASE") {
      return { exitCode: 1, output: formatIntentDecision(releaseFailure) };
    }
    return { exitCode: 1, output: formatIntentDecision(result) };
  } catch (error) {
    return { exitCode: 1, output: `FAILED ${redact(messageOf(error), redactKey)}` };
  }
}

function parseArgs(argv) {
  let fixturePath = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--fixture") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("usage: node scripts/intent-preflight.mjs [--fixture <file>]");
      fixturePath = value;
      index += 1;
    } else if (arg.startsWith("--fixture=")) {
      const value = arg.slice("--fixture=".length);
      if (!value) throw new Error("usage: node scripts/intent-preflight.mjs [--fixture <file>]");
      fixturePath = value;
    } else if (arg === "--help" || arg === "-h") {
      return { help: true, fixturePath: null };
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { help: false, fixturePath };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.log(`FAILED ${redact(messageOf(error))}`);
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log("usage: node scripts/intent-preflight.mjs [--fixture <file>]");
    return;
  }
  const result = await runIntentPreflight({ fixturePath: args.fixturePath });
  console.log(result.output);
  process.exitCode = result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
