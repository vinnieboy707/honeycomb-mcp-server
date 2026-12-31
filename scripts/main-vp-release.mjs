// PURPOSE: Operator script that runs main vp release for honeycomb-mcp-server.
// Read-only main VP release loader. No signing key, no send, no Supabase write.
//
// Sources:
//   MAIN_VP_RELEASE_FILE=/path/to/release.json
//   MAIN_VP_RELEASE_JSON='{"proposalId":42,"issuedBy":"main-vp","expiresAt":...,"chain":"base","route":"cbBTC>cbZEC"}'
//
// The gate release shape is exactly { proposalId, issuedBy, expiresAt }. The
// stored release adds chain and route so the loader can refuse a release for
// another chain or route before the gate sees it. The loader returns only the
// three gate fields on success.

import { readFileSync } from "node:fs";
import { CONFIGURED_CHAIN, MAIN_VP } from "../relay-worker/src/intent-gate.js";

const ALLOWED_FIELDS = ["proposalId", "issuedBy", "expiresAt", "chain", "route"];

function refuse(code, reason) {
  return { ok: false, decision: "REFUSE", reasonCode: code, reason };
}

function show(value) {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (typeof value === "string") return value.trim() === "" ? "empty" : JSON.stringify(value);
  return JSON.stringify(value);
}

function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}

function configuredChain(value) {
  if (typeof value === "number") {
    return value === CONFIGURED_CHAIN.chainId ? CONFIGURED_CHAIN.name : "";
  }
  const text = textOf(value).toLowerCase();
  if (text === CONFIGURED_CHAIN.name.toLowerCase()) return CONFIGURED_CHAIN.name;
  if (text === String(CONFIGURED_CHAIN.chainId)) return CONFIGURED_CHAIN.name;
  return "";
}

function messageOf(error) {
  if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  return String(error === undefined || error === null ? "unknown failure" : error).trim() || "unknown failure";
}

export function loadMainVpRelease(options = {}) {
  const env = options.env || {};
  const now = options.now;
  const readFileImpl = options.readFileImpl || readFileSync;

  if (typeof now !== "number" || !Number.isFinite(now) || now <= 0) {
    return refuse(
      "MISSING_VALUE",
      `release loader time now must be epoch milliseconds above 0, saw ${show(now)}`
    );
  }

  const filePath = textOf(env.MAIN_VP_RELEASE_FILE);
  const jsonText = textOf(env.MAIN_VP_RELEASE_JSON);
  if (!filePath && !jsonText) {
    return refuse(
      "NO_RELEASE_SOURCE",
      "no main VP release is configured: set MAIN_VP_RELEASE_FILE or MAIN_VP_RELEASE_JSON"
    );
  }
  if (filePath && jsonText) {
    return refuse(
      "RELEASE_SOURCE_CONFLICT",
      "set only one of MAIN_VP_RELEASE_FILE and MAIN_VP_RELEASE_JSON"
    );
  }

  let text = jsonText;
  if (filePath) {
    try {
      text = readFileImpl(filePath, "utf8");
    } catch (error) {
      if (error && error.code === "ENOENT") {
        return refuse("RELEASE_MISSING", `main VP release file is missing: ${filePath}`);
      }
      return refuse(
        "RELEASE_MALFORMED",
        `main VP release file could not be read: ${messageOf(error)}`
      );
    }
  }

  let record;
  try {
    record = JSON.parse(text);
  } catch (error) {
    return refuse("RELEASE_MALFORMED", `main VP release is not valid JSON: ${messageOf(error)}`);
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return refuse("RELEASE_MALFORMED", "main VP release must be a JSON object");
  }

  const extra = Object.keys(record).filter((key) => !ALLOWED_FIELDS.includes(key));
  if (extra.length > 0) {
    return refuse(
      "RELEASE_MALFORMED",
      `main VP release has unexpected field ${show(extra[0])}`
    );
  }
  for (const field of ALLOWED_FIELDS) {
    if (!(field in record)) {
      return refuse("RELEASE_MALFORMED", `main VP release field ${field} is missing`);
    }
  }

  if (!Number.isInteger(record.proposalId) || record.proposalId <= 0) {
    return refuse(
      "RELEASE_MALFORMED",
      `main VP release proposalId must be a positive integer, saw ${show(record.proposalId)}`
    );
  }
  if (record.issuedBy !== MAIN_VP) {
    return refuse(
      "RELEASE_MALFORMED",
      `main VP release issuer is ${show(record.issuedBy)}, expected ${show(MAIN_VP)}`
    );
  }
  if (
    typeof record.expiresAt !== "number" ||
    !Number.isFinite(record.expiresAt) ||
    record.expiresAt <= 0
  ) {
    return refuse(
      "RELEASE_MALFORMED",
      `main VP release expiresAt must be epoch milliseconds above 0, saw ${show(record.expiresAt)}`
    );
  }

  const expectedChain = CONFIGURED_CHAIN.name;
  const releaseChain = configuredChain(record.chain);
  if (!releaseChain) {
    if (typeof record.chain !== "string" || record.chain.trim() === "") {
      return refuse(
        "RELEASE_MALFORMED",
        `main VP release chain must be a non-empty chain name, saw ${show(record.chain)}`
      );
    }
    return refuse(
      "RELEASE_WRONG_CHAIN",
      `main VP release chain is ${show(record.chain)}, expected ${show(expectedChain)}`
    );
  }
  if (options.chain !== undefined && options.chain !== null && options.chain !== "") {
    const intentChain = configuredChain(options.chain);
    if (intentChain !== expectedChain || releaseChain !== intentChain) {
      return refuse(
        "RELEASE_WRONG_CHAIN",
        `main VP release chain ${show(record.chain)} does not match intent chain ${show(options.chain)}`
      );
    }
  }

  if (typeof record.route !== "string" || record.route.trim() === "") {
    return refuse(
      "RELEASE_MALFORMED",
      `main VP release route must be a non-empty route string, saw ${show(record.route)}`
    );
  }
  const route = record.route.trim();
  const intentRoute = textOf(options.route);
  if (!intentRoute || route !== intentRoute) {
    return refuse(
      "RELEASE_WRONG_ROUTE",
      `main VP release route is ${show(route)}, expected ${show(intentRoute)}`
    );
  }

  if (record.expiresAt <= now) {
    return refuse(
      "RELEASE_EXPIRED",
      `main VP release expired at ${record.expiresAt} ms, current time is ${now} ms`
    );
  }

  return {
    ok: true,
    release: {
      proposalId: record.proposalId,
      issuedBy: record.issuedBy,
      expiresAt: record.expiresAt,
    },
  };
}
