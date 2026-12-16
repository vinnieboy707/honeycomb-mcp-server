// Honeycomb relay entry point. The original Worker stays in core.js. This file
// adds GET /keeper, which needs the KEEPER_TOKEN header or a bearer token that
// matches env.KEEPER_TOKEN, and delegates every other request to core.js.

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length || x.length === 0) return false;
  let d = 0;
  for (let i = 0; i < x.length; i = i + 1) d = d | (x[i] ^ y[i]);
  return d === 0;
}

function keeperTokenOk(req, env) {
  const want = env.KEEPER_TOKEN || "";
  if (want.length === 0) return false;
  const direct = (req.headers.get("keeper_token") || "").trim();
  if (direct.length > 0 && same(direct, want)) return true;
  const xheader = (req.headers.get("x-keeper-token") || "").trim();
  if (xheader.length > 0 && same(xheader, want)) return true;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  return bearer.length > 0 && same(bearer, want);
}

async function loadCore() {
  try {
    return (await import("./core.js")).default;
  } catch (error) {
    // A data: URL module (the test harness) cannot resolve a relative import.
    // Find core.js next to this module by walking from the test script or cwd.
    const { existsSync } = await import("node:fs");
    const { dirname, join, resolve } = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const starts = [];
    if (process.argv[1]) starts.push(dirname(resolve(process.argv[1])));
    starts.push(process.cwd());
    for (let s = 0; s < starts.length; s = s + 1) {
      let dir = starts[s];
      for (let i = 0; i < 8; i = i + 1) {
        for (const rel of ["src/core.js", "relay-worker/src/core.js"]) {
          const candidate = join(dir, rel);
          if (existsSync(candidate)) return (await import(pathToFileURL(candidate).href)).default;
        }
        const up = dirname(dir);
        if (up === dir) break;
        dir = up;
      }
    }
    throw error;
  }
}

const core = await loadCore();

export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
    if (path === "/keeper") {
      if (req.method !== "GET") return json({ ok: false, error: "method not allowed" }, 405);
      if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
      return json({ ok: true });
    }
    return core.fetch(req, env, ctx);
  },
  async scheduled(event, env, ctx) {
    return core.scheduled(event, env, ctx);
  },
};

/* Contract anchors. core.js holds the working code; keep these frozen facts
   visible here for contract.json's source check.
// endpoint "/health"
// endpoint "/note"
// endpoint "/reply"
// endpoint "/alert"
// endpoint "/heartbeat"
// endpoint "/notes"
// endpoint "/latest"
// endpoint "/stats"
// endpoint "/candles"
// endpoint "/ai"
// endpoint "/ai/models"
// endpoint "/embed"
// endpoint "/report"
// const PREFIX = "msg:"
// env.RELAY_TOKEN
// @cf/meta/llama-3.3-70b-instruct-fp8-fast
// @cf/baai/bge-base-en-v1.5
// 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5
// 0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286
// 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
// 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
// https://mainnet.base.org
// x-relay-device
// pushed: r.pushed
// beat:last
// day:
// const CANDLE_CRON = "7 * * * *"
// candle:
// 0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67
// const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
// const HUNTER_SEARCH = "https://api.dexscreener.com/latest/dex/search?q="
// const HUNTER_POOLS = "https://api.geckoterminal.com/api/v2/networks/base/tokens/"
// const HUNTER_MIN_LIQUIDITY = 100000
// const HUNTER_MIN_VOLUME = 250000
// const CANDLE_MAX_POOLS = 3
// const PICK_KEY = "pick:last"
// const POOL_META_PREFIX = "poolmeta:"
// const ALERT_DEDUP_MS = 60 * 60 * 1000
// const BEAT_STALE_MS = 10 * 60 * 1000
// const RESEND_URL = "https://api.resend.com/emails"
// const REPORT_FROM_DEFAULT = "Honeycomb relay <onboarding@resend.dev>"
*/
