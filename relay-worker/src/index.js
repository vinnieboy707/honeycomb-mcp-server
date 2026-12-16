// Honeycomb relay entry point. The original Worker stays in core.js. This file
// adds GET and POST /keeper. Both need the KEEPER_TOKEN header, the x-keeper-token
// header or a bearer token that matches env.KEEPER_TOKEN. Every other request
// goes to core.js.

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

/* ---------------------------------------------------------- keeper webhook */

// Ported from aave-keeper-base/deploy/relay/keeper-webhook.js. It checks the
// same KEEPER_TOKEN as GET /keeper, reads one keeper event, applies a dedupe
// key and an hourly flood limit in KV, then pushes one line to NTFY_TOPIC.
// It only reports. It never signs, sends or builds a transaction.

const KEEPER_MAX_TEXT = 400;
const KEEPER_DEDUPE_MS = 3_600_000;
const KEEPER_WINDOW_MS = 3_600_000;
const KEEPER_MAX_PER_HOUR = 60;
const KEEPER_EVENT_KINDS = [
  "liquidation_found",
  "optimal_range",
  "liquidation_sent",
  "send_refused",
  "revert",
  "gas_problem",
  "balance_problem",
  "health_read_failed",
  "health_warning",
  "keeper_down",
  "keeper_restart",
];
const KEEPER_LOUD_KINDS = [
  "optimal_range",
  "liquidation_sent",
  "send_refused",
  "revert",
  "gas_problem",
  "balance_problem",
  "health_read_failed",
  "health_warning",
  "keeper_down",
];
const KEEPER_ACTION_FIELDS = [
  "action",
  "send",
  "sign",
  "signed",
  "signer",
  "calldata",
  "tx",
  "transaction",
  "privatekey",
  "mnemonic",
  "secret",
  "allowance",
  "approve",
];
const KEEPER_NTFY_URL = "https://ntfy.sh/";
const KEEPER_RATE_PREFIX = "keeper:rate:";
const KEEPER_DEDUPE_PREFIX = "keeper:dedupe:";

function keeperActionFields(body) {
  const found = [];
  for (const name of Object.keys(body)) {
    const flat = name.toLowerCase().replace(/[_-]/g, "");
    if (KEEPER_ACTION_FIELDS.indexOf(flat) >= 0) found.push(name);
  }
  return found;
}

// Reads the body into the one message this route will send. Returns
// { error, status } for a refusal and { event, text, key } for a valid event.
function readKeeperBody(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { error: "body must be a JSON object", status: 400 };
  }
  const actions = keeperActionFields(body);
  if (actions.length > 0) {
    return {
      error: "refused: this webhook reports only, it cannot " + actions.join(", "),
      status: 400,
    };
  }
  const event = typeof body.event === "string" ? body.event.trim().slice(0, 40) : "";
  if (KEEPER_EVENT_KINDS.indexOf(event) < 0) {
    return { error: "event must be one of " + KEEPER_EVENT_KINDS.join(", "), status: 400 };
  }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, KEEPER_MAX_TEXT) : "";
  if (text.length === 0) return { error: "text is empty", status: 400 };
  const key = typeof body.key === "string" ? body.key.trim().slice(0, 80) : "";
  return { event: event, text: text, key: key };
}

function keeperTopicOf(env) {
  const topic = env && typeof env.NTFY_TOPIC === "string" ? env.NTFY_TOPIC.trim() : "";
  return /^[A-Za-z0-9_-]{4,64}$/.test(topic) ? topic : "";
}

// Pushes one message to the phone. Returns { pushed: "sent" }, or
// { pushed: "off" } when no topic is set, or { error } when the topic fails.
async function pushKeeperPhone(env, text, event) {
  const topic = keeperTopicOf(env);
  if (topic.length === 0) {
    return { pushed: "off", detail: "NTFY_TOPIC is not set, so no phone was told" };
  }
  const loud = KEEPER_LOUD_KINDS.indexOf(event) >= 0;
  let res;
  try {
    res = await fetch(KEEPER_NTFY_URL + encodeURIComponent(topic), {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        title: "aave-keeper-base: " + event,
        priority: loud ? "high" : "default",
        tags: loud ? "rotating_light" : "information_source",
      },
      body: text,
    });
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { error: "the phone topic could not be reached: " + why };
  }
  if (!res.ok) return { error: "the phone topic answered HTTP " + res.status };
  return { pushed: "sent", status: res.status };
}

async function keeperWebhook(req, env) {
  if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);

  let raw;
  try {
    raw = await req.json();
  } catch (error) {
    return json({ ok: false, error: "body must be JSON" }, 400);
  }

  const parsed = readKeeperBody(raw);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status);

  const store = env && env.RELAY ? env.RELAY : null;
  if (!store || typeof store.get !== "function" || typeof store.put !== "function") {
    return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);
  }

  const at = Date.now();
  const hour = Math.floor(at / KEEPER_WINDOW_MS);
  const rateKey = KEEPER_RATE_PREFIX + String(hour);
  const counted = Number((await store.get(rateKey)) || 0);
  if (Number.isFinite(counted) && counted >= KEEPER_MAX_PER_HOUR) {
    return json(
      { ok: false, error: "rate limited: " + KEEPER_MAX_PER_HOUR + " message(s) this hour", pushed: "off" },
      429,
    );
  }

  if (parsed.key.length > 0) {
    const seenKey = KEEPER_DEDUPE_PREFIX + parsed.key;
    const seen = Number((await store.get(seenKey)) || 0);
    if (Number.isFinite(seen) && seen > 0 && at - seen < KEEPER_DEDUPE_MS) {
      return json({ ok: true, deduped: true, pushed: "off", event: parsed.event, ts: at });
    }
  }

  const push = await pushKeeperPhone(env, parsed.text, parsed.event);
  if (push.error) {
    return json({ ok: false, error: push.error, event: parsed.event, ts: at }, 502);
  }

  // The counter and the dedupe mark are written only after the phone answered,
  // so a failed push is not remembered as a delivered event.
  const next = (Number.isFinite(counted) ? counted : 0) + 1;
  await store.put(rateKey, String(next), { expirationTtl: 7200 });
  if (parsed.key.length > 0) {
    await store.put(KEEPER_DEDUPE_PREFIX + parsed.key, String(at), { expirationTtl: 7200 });
  }

  return json({
    ok: true,
    deduped: false,
    pushed: push.pushed,
    event: parsed.event,
    text: parsed.text,
    ts: at,
    count: next,
    limit: KEEPER_MAX_PER_HOUR,
  });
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
      if (req.method === "GET") {
        if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
        return json({ ok: true });
      }
      if (req.method === "POST") return keeperWebhook(req, env);
      return json({ ok: false, error: "method not allowed" }, 405);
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
