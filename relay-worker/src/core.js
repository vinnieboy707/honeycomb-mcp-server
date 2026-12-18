// Honeycomb relay: a small message mailbox on Cloudflare Workers.
// Two readers (Chenzo on the phone page, buffy from the cloud) share one KV namespace.
// It also has Workers AI helpers (/ai, /embed), an alert channel (/alert, /heartbeat),
// a 5 minute keeper watchdog, a daily read-only keeper check with a small ledger, and
// an hourly swap candle for the two Base pools the hunter uses, and an optional
// daily report mail through Resend, so the clock runs with no machine on.
// It never reaches vdizzle, never signs anything, never reads a private key and
// never sends a transaction.

const PREFIX = "msg:";
const MAX_TEXT = 4000;
const MAX_LIST = 50;

// @cf/meta/llama-3.1-8b-instruct was deprecated on 2026-05-30, so it is not used.
const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const AI_MODEL_SCOUT = "@cf/meta/llama-4-scout-17b-16e-instruct";
const AI_MODEL_QWEN = "@cf/qwen/qwen2.5-coder-32b-instruct";
const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";
const MAX_PROMPT = 8000;
const MAX_TOKENS = 1200;
const MAX_EMBED_TEXTS = 20;
const MAX_EMBED_CHARS = 4000;

const LEVELS = ["alert", "warn", "info"];

// The watchdog runs every 5 minutes and looks at the last heartbeat.
const DAILY_CRON = "17 15 * * *";
const WATCH_CRON = "*/5 * * * *";
const BEAT_KEY = "beat:last";
const BEAT_STALE_MS = 10 * 60 * 1000;
const ALERT_KEY_PREFIX = "alert:";
const ALERT_DEDUP_MS = 60 * 60 * 1000;
const OUTBOUND_TIMEOUT_MS = 10_000;
const DAY_KEY_PREFIX = "day:";

// The hourly candle run. The pool list is not fixed: the Worker makes the same pick
// the hunter (honeycomb/hunt.py) makes, in the same order, from the same public
// sources. The rules are copied from that file, so a change there needs a change
// here too:
//   1. Dexscreener search "USDC base": keep Base pairs with liquidity at or over
//      100000 and a 24 hour price change, keep the deepest pair per token, rank by
//      the change.
//   2. GeckoTerminal pools for the token: keep the pools where the token is the
//      base, take the deepest one.
//   3. Refuse it when that pool is not the pair Dexscreener showed, or its reserve
//      is under 100000, or its 24 hour volume is under 250000.
// The hunter also needs 24 filled candle hours. The Worker cannot pay that many
// calls, so it reads the last hour and writes no row when the pool wrote no Swap
// log. That gap is written in README.md.
const CANDLE_CRON = "7 * * * *";
const CANDLE_PREFIX = "candle:";
const SWAP_TOPIC = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";
const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const HUNTER_SEARCH = "https://api.dexscreener.com/latest/dex/search?q=";
const HUNTER_QUERY = "USDC base";
const HUNTER_POOLS = "https://api.geckoterminal.com/api/v2/networks/base/tokens/";
const HUNTER_MIN_LIQUIDITY = 100000;
const HUNTER_MIN_VOLUME = 250000;
const CANDLE_MAX_POOLS = 3; // three pools keep one run under 50 subrequests on the free plan
const POOL_META_PREFIX = "poolmeta:";
const POOL_META_TTL = 7776000; // 90 days, the same life as a candle
const PICK_KEY = "pick:last";
const PICK_TTL = 7776000; // 90 days, so a failed source cannot resurrect a dead pool
const SELECTOR_TOKEN0 = "0x0dfe1681";
const SELECTOR_TOKEN1 = "0xd21220a7";
const SELECTOR_DECIMALS = "0x313ce567";
const SELECTOR_FEE = "0xddca3f43";
const HOUR_SECONDS = 3600;
const BLOCK_SECONDS = 2; // the first guess only; the real rate is read from the chain
const CANDLE_CHUNK_BLOCKS = 6000;
const CANDLE_MAX_CHUNKS = 6; // 36000 blocks, about two hours. A wider window is cut, and the note says so.
const CANDLE_TTL = 7776000; // 90 days, the same life as a day record

// Balance guards, in wei. 200000000000000 = 0.0002 ETH.
const OPERATOR_MIN_WEI = BigInt("200000000000000");
const OWNER_MIN_WEI = BigInt("200000000000000");
const GAS_LOW_GWEI = 0.01;

// The check reads Base through public RPC endpoints. Read only.
const RPC_URLS = ["https://base-rpc.publicnode.com", "https://mainnet.base.org"];
const KEEPER_LOGS = "0xb157626af1afc4438222895540fad665d97c807d";
const KEEPER_OPERATOR = "0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f";
const KEEPER_OWNER = "0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a";
const KEEPER_DEPTH = 3000;

// Aave V3 Pool on Base, and the LiquidationCall event signature.
const AAVE_POOL = "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5";
const LIQ_TOPIC = "0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286";
const DAY_BLOCKS = 43200; // about 24 hours on Base
const CHUNK_BLOCKS = 2000;
const OPERATOR_LOWER = KEEPER_OPERATOR.toLowerCase();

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

async function tokenOk(req, env, allowQuery) {
  const want = env.RELAY_TOKEN || "";
  if (want.length === 0) return false;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  if (bearer.length > 0 && same(bearer, want)) return true;
  if (allowQuery === true) {
    const q = new URL(req.url).searchParams.get("token") || "";
    if (q.length > 0 && same(q, want)) return true;
  }
  return false;
}

function pad(n, w) {
  const s = String(n);
  return s.length >= w ? s : "0".repeat(w - s.length) + s;
}

function randomHex(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (let i = 0; i < a.length; i = i + 1) out = out + a[i].toString(16).padStart(2, "0");
  return out;
}

async function readBody(req) {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch (e) {
    console.log("request body rejected: " + (e && e.message ? e.message : String(e)));
  }
  return null;
}

// The device names itself in X-Relay-Device. Anything outside a-z, 0-9 and one
// dash becomes "unknown", so a header can never smuggle in a script or a space.
function deviceOf(req) {
  const raw = (req.headers.get("x-relay-device") || "").trim().toLowerCase().slice(0, 32);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(raw)) return "unknown";
  return raw;
}

async function addNote(env, from, text, level, device) {
  if (typeof text !== "string") return { error: "text must be a string" };
  const body = text.trim();
  if (body.length === 0) return { error: "text is empty" };
  if (from !== "chenzo" && from !== "buffy") return { error: 'from must be "chenzo" or "buffy"' };
  const lvl = LEVELS.indexOf(level) >= 0 ? level : "info";
  const ts = Date.now();
  const id = pad(ts, 13) + "-" + randomHex(3);
  const dev = typeof device === "string" && device.length > 0 ? device : "unknown";
  const rec = { id: id, from: from, text: body.slice(0, MAX_TEXT), ts: ts, level: lvl, device: dev };
  await env.RELAY.put(PREFIX + id, JSON.stringify(rec));
  return { ok: true, id: rec.id, from: rec.from, text: rec.text, ts: rec.ts, level: rec.level, device: rec.device };
}

async function listKeys(env, prefix) {
  const names = [];
  let cursor;
  let complete = false;
  for (let page = 0; page < 200; page = page + 1) {
    const opts = { prefix: prefix };
    if (cursor) opts.cursor = cursor;
    const res = await env.RELAY.list(opts);
    if (!res || !Array.isArray(res.keys)) {
      const why = "KV list returned no keys array for prefix " + prefix;
      console.log(why);
      throw new Error(why);
    }
    const keys = res.keys;
    for (let i = 0; i < keys.length; i = i + 1) names.push(keys[i].name);
    if (res.list_complete || !res.cursor) {
      complete = true;
      break;
    }
    cursor = res.cursor;
  }
  if (!complete) {
    const why = "KV list stopped at the 200 page cap for prefix " + prefix + "; the result is incomplete";
    console.log(why);
    throw new Error(why);
  }
  return names;
}

async function allNotes(env) {
  const names = await listKeys(env, PREFIX);
  const out = [];
  const warnings = [];
  for (let i = 0; i < names.length; i = i + 1) {
    const raw = await env.RELAY.get(names[i]);
    if (raw === null || raw === undefined) continue;
    try {
      out.push(JSON.parse(raw));
    } catch (e) {
      const why = "damaged message skipped: " + names[i] + ": " + (e && e.message ? e.message : String(e));
      console.log(why);
      warnings.push(why);
    }
  }
  out.sort(function (a, b) {
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
  return { notes: out, warnings: warnings };
}

/* ------------------------------------------------------------- alerts */

// Write an alert as a normal message. A dedup key stops repeats for one hour.
async function raiseAlert(env, text, level, dedupKey, device) {
  const key = typeof dedupKey === "string" ? dedupKey.trim().slice(0, 80) : "";
  const warnings = [];
  if (key) {
    const store = ALERT_KEY_PREFIX + key;
    const raw = await env.RELAY.get(store);
    let last = 0;
    if (raw !== null && raw !== undefined && raw !== "") {
      last = Number(raw);
      if (!Number.isFinite(last) || last <= 0) {
        const why = "alert dedupe record damaged: " + store + ": expected a positive epoch time";
        console.log(why);
        warnings.push(why);
        last = 0;
      }
    }
    if (last > 0 && Date.now() - last < ALERT_DEDUP_MS) return { deduped: true, warnings: warnings };
    await env.RELAY.put(store, String(Date.now()), { expirationTtl: 7200 });
  }
  const saved = await addNote(env, "buffy", text, level, typeof device === "string" && device.length > 0 ? device : "worker");
  if (saved.error) return { error: saved.error, warnings: warnings };
  const pushed = await notify(env, text, level);
  return { note: saved, pushed: pushed, warnings: warnings };
}

/* --------------------------------------------------------------- notify */

const NTFY_URL = "https://ntfy.sh/";

// An optional push to a phone. It runs only when NTFY_TOPIC is set.
// A push must never block a write and never turn into a caller error, so every
// failure is caught and returned as a short word. Returns "off", "sent",
// "http <code>" or "error".
function ntfyTopic(env) {
  const t = env && typeof env.NTFY_TOPIC === "string" ? env.NTFY_TOPIC.trim() : "";
  return /^[A-Za-z0-9_-]{4,64}$/.test(t) ? t : "";
}

async function notify(env, text, level) {
  const topic = ntfyTopic(env);
  if (topic.length === 0) return "off";
  try {
    const res = await fetch(NTFY_URL + encodeURIComponent(topic), {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        title: "Honeycomb relay",
        priority: level === "alert" ? "high" : "default",
        tags: level === "alert" ? "rotating_light" : "information_source",
      },
      body: String(text).slice(0, 4000),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.log("phone push failed: HTTP " + res.status);
      return "http " + res.status;
    }
    return "sent";
  } catch (error) {
    console.log("phone push failed: " + (error && error.message ? error.message : String(error)));
    return "error";
  }
}

/* --------------------------------------------------------------- report */

// The daily report by mail, through Resend. It runs only when RESEND_API_KEY and
// REPORT_TO are both Worker secrets. Like the push, a send never blocks the keeper
// note and never turns into a caller error: every failure comes back as a short word.
// No KV write: the daily send carries an Idempotency-Key, so a rerun of the same day
// is answered by Resend, not sent twice.
const RESEND_URL = "https://api.resend.com/emails";
const REPORT_FROM_DEFAULT = "Honeycomb relay <onboarding@resend.dev>";
const REPORT_MIN_ETH = 0.0002;
const REPORT_DOCS = "https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker";
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

function reportTo(env) {
  const t = env && typeof env.REPORT_TO === "string" ? env.REPORT_TO.trim() : "";
  return t.length <= 254 && EMAIL_RE.test(t) ? t : "";
}

function reportFrom(env) {
  const f = env && typeof env.REPORT_FROM === "string" ? env.REPORT_FROM.trim() : "";
  if (f.length === 0 || f.length > 120) return REPORT_FROM_DEFAULT;
  const m = /^[^<>"\x00-\x1f\x7f\u2028\u2029,;@]*<([^<>\s]+)>$/.exec(f);
  if (m && EMAIL_RE.test(m[1])) return f;
  return EMAIL_RE.test(f) ? f : REPORT_FROM_DEFAULT;
}

// Build the report from the day record the keeper check writes. With no record, the
// report says the check failed and quotes the failure line. Plain text, no token.
function buildReport(rec, failure) {
  const lines = [];
  const day = rec && typeof rec.day === "string" ? rec.day : new Date().toISOString().slice(0, 10);
  lines.push("HONEYCOMB RELAY - DAILY REPORT");
  lines.push("");
  if (!rec) {
    lines.push("Day: " + day);
    lines.push("");
    lines.push("RESULT: the daily check failed, so there is no day record.");
    lines.push("");
    lines.push("   What: " + String(failure || "unknown failure").slice(0, 600));
    lines.push("   Why:  with no record, today's balances and liquidations are unknown.");
    lines.push("   Do:   check the RPC hosts, then wait for the next run at 15:17 UTC.");
    lines.push("");
  } else {
    const has = function (v) {
      return v !== undefined && v !== null && v !== "";
    };
    lines.push("Day: " + day + "   Block: " + (has(rec.block) ? rec.block : "?"));
    lines.push("Operator: " + (has(rec.operatorEth) ? rec.operatorEth : "?") + " ETH   Owner: " + (has(rec.ownerEth) ? rec.ownerEth : "?") + " ETH");
    lines.push("Nonce: " + (has(rec.nonce) ? rec.nonce : "?") + "   Gas: " + (has(rec.gasGwei) ? rec.gasGwei : "?") + " gwei");
    lines.push("Liquidations: " + (has(rec.liquidations) ? rec.liquidations : "?") + "   Failed ranges: " + (has(rec.chunksFailed) ? rec.chunksFailed : "?"));
    lines.push("");
    const problems = [];
    const op = Number(rec.operatorEth);
    const own = Number(rec.ownerEth);
    const gas = Number(rec.gasGwei);
    if (has(rec.operatorEth) && Number.isFinite(op) && op < REPORT_MIN_ETH) {
      problems.push(["The operator holds " + rec.operatorEth + " ETH, under the 0.0002 ETH guard.", "With no gas the keeper cannot repay a borrower.", "Top up the operator wallet."]);
    }
    if (has(rec.ownerEth) && Number.isFinite(own) && own < REPORT_MIN_ETH) {
      problems.push(["The owner holds " + rec.ownerEth + " ETH, under the 0.0002 ETH guard.", "The owner is the refill path for the operator.", "Top up the owner wallet."]);
    }
    if (has(rec.gasGwei) && Number.isFinite(gas) && gas <= GAS_LOW_GWEI) {
      problems.push(["Gas is " + rec.gasGwei + " gwei.", "This is a cheap window for a repay.", "Run the keeper sweep while gas is low."]);
    }
    if (typeof rec.chunksFailed === "number" && rec.chunksFailed > 0) {
      problems.push([rec.chunksFailed + " block ranges of the daily scan failed.", "The liquidation count is then too low.", "Check the RPC hosts before you trust the count."]);
    }
    if (typeof rec.liquidations === "number" && rec.liquidations > 0) {
      problems.push([rec.liquidations + " liquidation call(s) from the operator in the last day.", "An event count, not a profit. Only a fill counts.", "Read the debt assets in the day record."]);
    }
    if (problems.length === 0) {
      lines.push("RESULT: nothing needs you today.");
    } else {
      lines.push("RESULT: " + problems.length + " item(s) need a look.");
      lines.push("");
      for (let i = 0; i < problems.length; i = i + 1) {
        lines.push(i + 1 + ". " + problems[i][0]);
        lines.push("   Why: " + problems[i][1]);
        lines.push("   Do:  " + problems[i][2]);
      }
    }
    lines.push("");
  }
  lines.push("How it runs: " + REPORT_DOCS + "/README.md");
  lines.push("Readiness:   " + REPORT_DOCS + "/MAINNET.md");
  lines.push("");
  lines.push("No key and no balance moved. The relay reads. It never signs.");
  return { subject: "Honeycomb relay daily report " + day, text: lines.join("\n"), day: day };
}

// Returns { sent, detail }. sent is "off", "sent", "duplicate", "http <code>" or "error".
async function sendReport(env, report, idempotencyKey) {
  const key = env && typeof env.RESEND_API_KEY === "string" ? env.RESEND_API_KEY.trim() : "";
  const to = reportTo(env);
  if (key.length === 0 || to.length === 0) return { sent: "off", detail: "" };
  try {
    const headers = { authorization: "Bearer " + key, "content-type": "application/json" };
    if (typeof idempotencyKey === "string" && idempotencyKey.length > 0) headers["idempotency-key"] = idempotencyKey;
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ from: reportFrom(env), to: [to], subject: report.subject, text: report.text }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });
    if (res.ok) return { sent: "sent", detail: "" };
    // 409: this idempotency key was already used today. The mail of that run stands.
    if (res.status === 409) return { sent: "duplicate", detail: "" };
    let detail = "";
    try {
      const data = await res.json();
      detail = data && typeof data.message === "string" ? data.message : "";
    } catch (e) {
      detail = "response body was not JSON: " + (e && e.message ? e.message : String(e));
      console.log("report send failed: " + hideToken(detail, key).slice(0, 300));
    }
    const safeDetail = hideToken(detail, key).slice(0, 300);
    console.log("report send failed: HTTP " + res.status + (safeDetail ? ": " + safeDetail : ""));
    return { sent: "http " + res.status, detail: safeDetail };
  } catch (error) {
    const why = hideToken(error && error.message ? error.message : String(error), key).slice(0, 300);
    console.log("report send failed: " + why);
    return { sent: "error", detail: why };
  }
}

/* ------------------------------------------------------------------ AI */

function hideToken(message, token) {
  const text = String(message == null ? "" : message);
  if (typeof token === "string" && token.length > 0) return text.split(token).join("[hidden]");
  return text;
}

async function askAI(env, model, system, prompt) {
  const messages = [];
  if (system.length > 0) messages.push({ role: "system", content: system.slice(0, MAX_PROMPT) });
  messages.push({ role: "user", content: prompt });
  const out = await env.AI.run(model, { messages: messages, max_tokens: MAX_TOKENS });
  if (typeof out === "string") return out;
  if (out && typeof out.response === "string") return out.response;
  return JSON.stringify(out);
}

/* ------------------------------------------------------------- keeper */

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (e) {
    console.log("URL host lookup failed: " + (e && e.message ? e.message : String(e)));
    return url;
  }
}

// Ask each endpoint in turn. Throw with every reason when all of them fail.
async function rpc(method, params) {
  const failures = [];
  for (let i = 0; i < RPC_URLS.length; i = i + 1) {
    try {
      const res = await fetch(RPC_URLS[i], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params || [] }),
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });
      if (!res.ok) {
        const why = method + " -> HTTP " + res.status + " at " + hostOf(RPC_URLS[i]);
        failures.push(why);
        console.log("RPC host failed: " + why);
        continue;
      }
      const data = await res.json();
      if (!data || data.error) {
        const why = method + " -> " + ((data && data.error && data.error.message) || "RPC error") + " at " + hostOf(RPC_URLS[i]);
        failures.push(why);
        console.log("RPC host failed: " + why);
        continue;
      }
      return data.result;
    } catch (error) {
      const why = method + " -> " + (error && error.message ? error.message : error) + " at " + hostOf(RPC_URLS[i]);
      failures.push(why);
      console.log("RPC host failed: " + why);
    }
  }
  throw new Error(failures.join("; ") || method + " -> every RPC endpoint failed");
}

// Wei (hex) to ETH with 6 decimals, as a string. No rounding, just a cut.
function eth(weiHex) {
  const wei = BigInt(weiHex);
  const unit = BigInt("1000000000000000000");
  const whole = wei / unit;
  const frac = (wei % unit) / BigInt("1000000000000");
  return whole.toString() + "." + frac.toString().padStart(6, "0");
}

function gwei(weiHex) {
  return (Number(BigInt(weiHex)) / 1000000000).toFixed(2);
}

// The liquidator is the third word of the data, not a topic.
function liquidatorOf(log) {
  const data = String((log && log.data) || "");
  if (data.length < 2 + 64 * 3) return "";
  const word = data.slice(2 + 64 * 2, 2 + 64 * 3);
  return "0x" + word.slice(24).toLowerCase();
}

// Count this operator's Liquidations on the Aave V3 Pool over the last day.
// A chunk that fails is skipped and counted, so one bad range does not hide the rest.
async function scanLiquidations(block) {
  const from = Math.max(0, block - DAY_BLOCKS + 1);
  let liquidations = 0;
  let failed = 0;
  const reasons = [];
  const assets = new Set();
  for (let start = from; start <= block; start = start + CHUNK_BLOCKS) {
    const end = Math.min(start + CHUNK_BLOCKS - 1, block);
    let logs;
    try {
      logs = await rpc("eth_getLogs", [
        {
          address: AAVE_POOL,
          fromBlock: "0x" + start.toString(16),
          toBlock: "0x" + end.toString(16),
          topics: [LIQ_TOPIC],
        },
      ]);
      if (!Array.isArray(logs)) throw new Error("eth_getLogs returned no log list");
    } catch (error) {
      failed = failed + 1;
      const why = error && error.message ? error.message : String(error);
      reasons.push(why);
      console.log("liquidation chunk failed: blocks " + start + "-" + end + ": " + why);
      continue;
    }
    const list = logs;
    for (let i = 0; i < list.length; i = i + 1) {
      if (liquidatorOf(list[i]) !== OPERATOR_LOWER) continue;
      liquidations = liquidations + 1;
      const debt = String((list[i].topics && list[i].topics[2]) || "").toLowerCase();
      if (debt) assets.add(debt);
    }
  }
  return { liquidations: liquidations, assets: assets.size, failed: failed, reasons: reasons };
}

async function keeperCheck(env) {
  let step = "eth_blockNumber";
  let block = 0;
  let text;
  let rec = null;
  try {
    block = Number(BigInt(await rpc("eth_blockNumber", [])));
    step = "eth_getLogs";
    const from = block - KEEPER_DEPTH + 1;
    const logs = await rpc("eth_getLogs", [
      {
        address: KEEPER_LOGS,
        fromBlock: "0x" + from.toString(16),
        toBlock: "0x" + block.toString(16),
      },
    ]);
    if (!Array.isArray(logs)) throw new Error("eth_getLogs returned no log list");
    const count = logs.length;
    step = "eth_getBalance";
    const operatorWei = await rpc("eth_getBalance", [KEEPER_OPERATOR, "latest"]);
    const ownerWei = await rpc("eth_getBalance", [KEEPER_OWNER, "latest"]);
    step = "eth_getTransactionCount";
    const nonce = Number(BigInt(await rpc("eth_getTransactionCount", [KEEPER_OPERATOR, "latest"])));

    // These two are nice to have, so a failure here does not fail the whole check.
    let gasGwei = "unknown";
    let gasError = "";
    try {
      gasGwei = gwei(await rpc("eth_gasPrice", []));
    } catch (error) {
      gasGwei = "unknown";
      gasError = error && error.message ? error.message : String(error);
      console.log("keeper gas price read failed: " + gasError);
    }
    const scan = await scanLiquidations(block);

    text =
      "keeper check: block " +
      block +
      ", logs " +
      count +
      ", operator " +
      eth(operatorWei) +
      " ETH nonce " +
      nonce +
      ", owner " +
      eth(ownerWei) +
      " ETH, gas " +
      gasGwei +
      (gasError ? " (gas price read failed: " + gasError + ")" : "") +
      " gwei, liquidations " +
      scan.liquidations +
      (scan.failed
        ? " (scan incomplete: " + scan.failed + " chunks failed" + (scan.reasons.length ? "; last: " + scan.reasons[scan.reasons.length - 1] : "") + ")"
        : "");

    try {
      rec = {
        day: new Date().toISOString().slice(0, 10),
        block: block,
        logs: count,
        operatorEth: eth(operatorWei),
        ownerEth: eth(ownerWei),
        nonce: nonce,
        gasGwei: gasGwei,
        liquidations: scan.liquidations,
        assets: scan.assets,
        chunksFailed: scan.failed,
        ts: Date.now(),
      };
      await env.RELAY.put(DAY_KEY_PREFIX + rec.day, JSON.stringify(rec), { expirationTtl: 7776000 });
    } catch (error) {
      const why = error && error.message ? error.message : String(error);
      const line = "day record not saved: " + why;
      console.log(line);
      text = text + " (" + line + ")";
    }

    // Balance guards. A keeper with no gas earns nothing.
    if (BigInt(operatorWei) < OPERATOR_MIN_WEI) {
      await raiseAlert(
        env,
        "keeper balance: operator " + eth(operatorWei) + " ETH, under 0.000200. Top it up.",
        "alert",
        "balance-operator"
      );
    }
    if (BigInt(ownerWei) < OWNER_MIN_WEI) {
      await raiseAlert(
        env,
        "keeper balance: owner " + eth(ownerWei) + " ETH, under 0.000200. Top it up.",
        "alert",
        "balance-owner"
      );
    }
    if (gasGwei !== "unknown" && Number(gasGwei) <= GAS_LOW_GWEI) {
      await raiseAlert(
        env,
        "gas is low: " + gasGwei + " gwei. Good moment for a repay if a borrower is hot.",
        "info",
        "gas-low"
      );
    }
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    text = "keeper check failed at " + step + (block ? " (block " + block + ")" : "") + ": " + why;
    rec = null;
    console.log("keeper check failed: " + text);
  }
  // The mail goes out before the note, so the note can say whether it went.
  // With no sender set the note text is exactly what it was before.
  const report = buildReport(rec, text);
  // The key holds the day and the block, so a rerun on a new block, or a good run
  // after a failed one, is a new mail; the same run twice is one mail.
  const mailed = await sendReport(env, report, "relay-report/" + report.day + "/" + (rec ? rec.block : "failed"));
  if (mailed.sent !== "off") text = text + ", report " + mailed.sent;
  let noteError = "";
  try {
    const saved = await addNote(env, "buffy", text, "info");
    if (saved.error) {
      noteError = "keeper note not saved: " + saved.error;
      console.log(noteError);
    }
  } catch (error) {
    noteError = "keeper note not saved: " + (error && error.message ? error.message : String(error));
    console.log(noteError);
  }
  if (noteError) text = text + " | " + noteError;
  return text;
}

// Runs every 5 minutes. Writes an alert when the keeper has gone quiet.
async function watchdog(env) {
  const raw = await env.RELAY.get(BEAT_KEY);
  let last = 0;
  let note = "";
  let damage = "";
  if (raw !== null && raw !== undefined && raw !== "") {
    try {
      const beat = JSON.parse(raw);
      last = Number(beat.ts || 0);
      note = String(beat.note || "");
    } catch (e) {
      damage = e && e.message ? e.message : String(e);
      console.log("heartbeat record damaged, treating as no heartbeat: " + damage);
    }
  }
  if (!last) {
    const alertText = "keeper watchdog: no heartbeat yet" + (damage ? " (stored heartbeat was damaged: " + damage + ")" : "") + ". Post /heartbeat from the keeper.";
    await raiseAlert(env, alertText, "alert", "beat-missing");
    return "no heartbeat";
  }
  const age = Date.now() - last;
  if (age > BEAT_STALE_MS) {
    const mins = Math.round(age / 60000);
    await raiseAlert(
      env,
      "keeper watchdog: last heartbeat " + mins + " minutes ago" + (note ? " (" + note + ")" : "") + ". Check the keeper.",
      "alert",
      "beat-stale"
    );
    return "stale";
  }
  return "ok";
}

/* --------------------------------------------------------------- candles */

// The candle run reads only. It asks for a block, then for the Swap events of the
// last full hour. Every number below is computed from the log data, none is made up.

function wordAt(data, index) {
  const text = String(data || "");
  const start = 2 + index * 64;
  if (text.length < start + 64) return "";
  return text.slice(start, start + 64);
}

// A 32 byte word as a signed number. amount0 and amount1 are int256.
function signedWord(word) {
  let v = BigInt("0x" + word);
  if (v >= 1n << 255n) v = v - (1n << 256n);
  return v < 0n ? -v : v;
}

// The quote per base with 6 decimals, from the pool price after a swap.
// token1 per token0 (raw) = (sqrtPriceX96 / 2^96)^2, and the human price adds
// 10^(decimals0 - decimals1). When the quote is token0 the human price is turned
// over, so the square root moves to the other side of the division.
function priceScaled(sqrtWord, pool) {
  const s = BigInt("0x" + sqrtWord);
  const scale = 10n ** BigInt(pool.baseDecimals + 6 - pool.quoteDecimals);
  if (pool.quoteIsToken0) return ((1n << 192n) * scale) / (s * s);
  return (s * s * scale) / (1n << 192n);
}

function round6(value) {
  return Math.round(value * 1000000) / 1000000;
}

function isoHour(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 19) + "Z";
}

// Count one RPC call, so the note can say how many it took.
async function rpcCounted(meter, method, params) {
  meter.calls = meter.calls + 1;
  return rpc(method, params);
}

// The block number near a time. The chain gives the block rate: Base is faster
// than the first guess, so every fetched block corrects the step. If no block
// lands within 2 seconds after four tries, it throws: a candle must never carry
// the wrong hour.
async function blockNear(targetTs, headNumber, headTs, meter) {
  let guess = headNumber;
  let rate = BLOCK_SECONDS;
  let best = guess;
  let bestDiff = Infinity;
  for (let i = 0; i < 4; i = i + 1) {
    const block = await rpcCounted(meter, "eth_getBlockByNumber", ["0x" + guess.toString(16), false]);
    const ts = Number(BigInt(block.timestamp));
    const diff = ts - targetTs;
    if (Math.abs(diff) < bestDiff) {
      best = guess;
      bestDiff = Math.abs(diff);
    }
    if (bestDiff <= 2) return best;
    if (guess !== headNumber) {
      const span = Math.abs(headTs - ts);
      const count = Math.abs(headNumber - guess);
      if (span > 0 && count > 0) rate = span / count;
    }
    const step = Math.round(diff / rate);
    if (step === 0) break;
    const next = Math.max(0, Math.min(headNumber, guess - step));
    if (next === guess) break;
    guess = next;
  }
  if (bestDiff <= 2) return best;
  throw new Error("no block within 2 seconds of " + isoHour(targetTs) + " (last guess " + best + ", " + bestDiff + " seconds off)");
}

// One read of a public HTTP source, counted like an RPC call so the note can say
// how many calls the run took.
async function httpJson(meter, url) {
  meter.calls = meter.calls + 1;
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "honeycomb-relay/1.0 (read only)" },
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " from " + hostOf(url));
  try {
    return await res.json();
  } catch (error) {
    throw new Error("bad JSON from " + hostOf(url));
  }
}

async function ethCall(meter, to, data) {
  return rpcCounted(meter, "eth_call", [{ to: to, data: data }, "latest"]);
}

// The pools the hunter would pick now, in its order. Every rule and every floor
// comes from honeycomb/hunt.py; see the comment above CANDLE_CRON.
async function hunterPicks(meter) {
  const answer = await httpJson(meter, HUNTER_SEARCH + encodeURIComponent(HUNTER_QUERY));
  const best = new Map();
  if (!answer || !Array.isArray(answer.pairs)) throw new Error("Dexscreener answer had no pairs list");
  const pairs = answer.pairs;
  for (let i = 0; i < pairs.length; i = i + 1) {
    const pair = pairs[i] || {};
    if (String(pair.chainId || "").toLowerCase() !== "base") continue;
    const token = pair.baseToken || {};
    const address = String(token.address || "").toLowerCase();
    if (!address) continue;
    const liquidity = Number((pair.liquidity || {}).usd || 0);
    if (liquidity < HUNTER_MIN_LIQUIDITY) continue;
    const change = (pair.priceChange || {}).h24;
    if (change === undefined || change === null || !Number.isFinite(Number(change))) continue;
    const row = {
      token: address,
      symbol: String(token.symbol || ""),
      pair: String(pair.pairAddress || "").toLowerCase(),
      liquidity: liquidity,
      volume: Number((pair.volume || {}).h24 || 0),
      change: Number(change),
    };
    const seen = best.get(address);
    if (!seen || liquidity > seen.liquidity) best.set(address, row);
  }
  const ranked = Array.from(best.values()).sort(function (a, b) {
    return b.change - a.change;
  });
  const picks = [];
  const refused = [];
  for (let i = 0; i < ranked.length && picks.length < CANDLE_MAX_POOLS; i = i + 1) {
    const row = ranked[i];
    if (row.volume < HUNTER_MIN_VOLUME) {
      refused.push(row.symbol + ":thin_volume");
      continue;
    }
    let data;
    try {
      data = await httpJson(meter, HUNTER_POOLS + row.token + "/pools");
      if (!data || !Array.isArray(data.data)) throw new Error("answer had no pools list");
    } catch (error) {
      const why = error && error.message ? error.message : String(error);
      console.log("GeckoTerminal pool lookup failed for " + row.symbol + ": " + why);
      refused.push(row.symbol + ":source_unavailable");
      continue;
    }
    const rows = [];
    const items = data.data;
    for (let j = 0; j < items.length; j = j + 1) {
      const item = items[j] || {};
      const attrs = item.attributes || {};
      if (!attrs.address) continue;
      const baseId = String(((((item.relationships || {}).base_token || {}).data) || {}).id || "");
      const base = baseId.split("_").pop().toLowerCase();
      if (base !== row.token) continue;
      rows.push({
        address: String(attrs.address).toLowerCase(),
        reserve: Number(attrs.reserve_in_usd || 0),
        name: String(attrs.name || ""),
      });
    }
    if (!rows.length) {
      refused.push(row.symbol + ":wrong_base_token");
      continue;
    }
    rows.sort(function (a, b) {
      return b.reserve - a.reserve;
    });
    const deepest = rows[0];
    if (deepest.address !== row.pair) {
      refused.push(row.symbol + ":not_deepest_pool");
      continue;
    }
    if (deepest.reserve < HUNTER_MIN_LIQUIDITY) {
      refused.push(row.symbol + ":thin_liquidity");
      continue;
    }
    picks.push({ address: deepest.address, token: row.token, symbol: row.symbol, pair: row.pair });
  }
  return { picks: picks, refused: refused };
}

// token0, token1, decimals and fee, read once per pool and kept for 90 days. A pool
// that does not answer is not a concentrated pool, and no row is written for it.
async function poolMeta(env, meter, pool) {
  const key = POOL_META_PREFIX + pool.address;
  const warnings = [];
  let raw = null;
  try {
    raw = await env.RELAY.get(key);
  } catch (error) {
    const why = "pool meta read failed, reading chain: " + key + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  if (raw !== null && raw !== undefined) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("cached pool meta is not an object");
      return { meta: parsed, warnings: warnings };
    } catch (error) {
      const why = "pool meta damaged, reading again: " + key + ": " + (error && error.message ? error.message : String(error));
      console.log(why);
      warnings.push(why);
    }
  }
  const t0 = String((await ethCall(meter, pool.address, SELECTOR_TOKEN0)) || "");
  const t1 = String((await ethCall(meter, pool.address, SELECTOR_TOKEN1)) || "");
  if (!t0 || !t1) throw new Error("the pool did not answer token0 and token1; not a concentrated pool");
  const token0 = "0x" + t0.slice(-40).toLowerCase();
  const token1 = "0x" + t1.slice(-40).toLowerCase();
  const in0 = token0 === USDC_BASE;
  const in1 = token1 === USDC_BASE;
  if (!in0 && !in1) throw new Error("USDC is not in the pool");
  const base = in0 ? token1 : token0;
  if (base !== pool.token) throw new Error("the pool base is " + base + ", not " + pool.token);
  const d0 = Number(BigInt(await ethCall(meter, token0, SELECTOR_DECIMALS)));
  const d1 = Number(BigInt(await ethCall(meter, token1, SELECTOR_DECIMALS)));
  let fee = null;
  try {
    fee = Number(BigInt(await ethCall(meter, pool.address, SELECTOR_FEE)));
  } catch (error) {
    fee = null;
    const why = "pool fee read failed: " + pool.address + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  const meta = {
    token0: token0,
    token1: token1,
    decimals0: d0,
    decimals1: d1,
    quoteIsToken0: in0,
    baseDecimals: in0 ? d1 : d0,
    quoteDecimals: in0 ? d0 : d1,
    fee: fee,
  };
  try {
    await env.RELAY.put(key, JSON.stringify(meta), { expirationTtl: POOL_META_TTL });
  } catch (error) {
    const why = "pool meta write failed: " + key + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  return { meta: meta, warnings: warnings };
}

// The last good pick, kept so an outage does not leave a hole in the series.
// It is read only when a source fails, and its time goes into the line.
async function lastPick(env) {
  let raw;
  try {
    raw = await env.RELAY.get(PICK_KEY);
  } catch (error) {
    const why = "pick:last read failed, no stored pick reused: " + (error && error.message ? error.message : String(error));
    console.log(why);
    return { box: null, error: why };
  }
  if (raw === null || raw === undefined) return { box: null, error: "" };
  let box;
  try {
    box = JSON.parse(raw);
  } catch (error) {
    const why = "pick:last read failed, no stored pick reused: damaged stored pick: " + (error && error.message ? error.message : String(error));
    console.log(why);
    return { box: null, error: why };
  }
  if (!box || !Array.isArray(box.picks) || !box.picks.length) {
    const why = "pick:last read failed, no stored pick reused: stored pick is empty or damaged";
    console.log(why);
    return { box: null, error: why };
  }
  return { box: box, error: "" };
}

// One pool, one hour: open, high, low, close, volume and swap count.
// A failed chunk throws, so no half candle is ever stored.
async function poolCandle(meter, pool, fromBlock, toBlock) {
  let start = fromBlock;
  let cut = false;
  const chunks = Math.ceil((toBlock - fromBlock + 1) / CANDLE_CHUNK_BLOCKS);
  if (chunks > CANDLE_MAX_CHUNKS) {
    cut = true;
    start = toBlock - CANDLE_MAX_CHUNKS * CANDLE_CHUNK_BLOCKS + 1;
  }
  const logs = [];
  let calls = 0;
  for (let s = Math.max(0, start); s <= toBlock; s = s + CANDLE_CHUNK_BLOCKS) {
    const e = Math.min(s + CANDLE_CHUNK_BLOCKS - 1, toBlock);
    const list = await rpcCounted(meter, "eth_getLogs", [
      {
        address: pool.address,
        fromBlock: "0x" + s.toString(16),
        toBlock: "0x" + e.toString(16),
        topics: [SWAP_TOPIC],
      },
    ]);
    calls = calls + 1;
    if (!Array.isArray(list)) throw new Error("eth_getLogs returned no log list for " + pool.address);
    for (let i = 0; i < list.length; i = i + 1) logs.push(list[i]);
  }
  logs.sort(function (a, b) {
    const x = Number(BigInt((a && a.blockNumber) || "0x0"));
    const y = Number(BigInt((b && b.blockNumber) || "0x0"));
    if (x !== y) return x - y;
    return Number(BigInt((a && a.logIndex) || "0x0")) - Number(BigInt((b && b.logIndex) || "0x0"));
  });

  let open = null;
  let high = null;
  let low = null;
  let close = null;
  let volume = 0n;
  let swaps = 0;
  let skipped = 0;
  for (let i = 0; i < logs.length; i = i + 1) {
    const data = String((logs[i] && logs[i].data) || "");
    const w0 = wordAt(data, 0);
    const w1 = wordAt(data, 1);
    const w2 = wordAt(data, 2);
    if (!w0 || !w1 || !w2) {
      skipped = skipped + 1;
      continue;
    }
    const price = Number(priceScaled(w2, pool)) / 1000000;
    if (!Number.isFinite(price) || price <= 0) {
      skipped = skipped + 1;
      continue;
    }
    swaps = swaps + 1;
    volume = volume + signedWord(pool.quoteIsToken0 ? w0 : w1);
    if (open === null) open = price;
    close = price;
    if (high === null || price > high) high = price;
    if (low === null || price < low) low = price;
  }
  if (skipped > 0) {
    console.log("candle swaps skipped: " + skipped + " log(s) had no usable data for " + pool.address);
  }

  return {
    calls: calls,
    cut: cut,
    swaps: swaps,
    skipped: skipped,
    candle: {
      pool: pool.id,
      poolAddress: pool.address,
      pair: pool.base + "/USDC",
      fee: pool.fee,
      unit: "USDC per " + pool.base,
      fromBlock: Math.max(0, start),
      toBlock: toBlock,
      open: open === null ? null : round6(open),
      high: high === null ? null : round6(high),
      low: low === null ? null : round6(low),
      close: close === null ? null : round6(close),
      volume: round6(Number(volume) / 10 ** pool.quoteDecimals),
      swaps: swaps,
      skipped: skipped,
      calls: calls,
      cut: cut,
    },
  };
}

function candleNote(candle) {
  return (
    "candle " +
    candle.pair +
    " " +
    candle.pool +
    " " +
    candle.hour +
    " close " +
    (candle.close === null ? "none" : candle.close.toFixed(6)) +
    " volume " +
    candle.volume.toFixed(6) +
    " swaps " +
    candle.swaps +
    " calls " +
    candle.calls +
    (candle.skipped ? " skipped " + candle.skipped : "") +
    (candle.cut ? " range cut" : "") +
    (candle.pick === "reused" ? " reused pick" : "")
  );
}

// Runs at minute 7. One row per hour and per pool, one line per pool.
// A key that is already there is not written again, so a rerun adds nothing.
async function candleRun(env) {
  const meter = { calls: 0 };
  const out = [];

  // The chain is the clock. The candle is the last full hour.
  let head = null;
  let why = "";
  try {
    head = await rpcCounted(meter, "eth_getBlockByNumber", ["latest", false]);
  } catch (error) {
    why = error && error.message ? error.message : String(error);
    console.log("candle head block read failed: " + why);
  }

  let hourSec;
  let fromBlock = 0;
  let toBlock = 0;
  if (head) {
    const headNumber = Number(BigInt(head.number));
    const headTs = Number(BigInt(head.timestamp));
    const end = Math.floor(headTs / HOUR_SECONDS) * HOUR_SECONDS;
    hourSec = end - HOUR_SECONDS;
    try {
      toBlock = await blockNear(end - 1, headNumber, headTs, meter);
      fromBlock = await blockNear(hourSec, headNumber, headTs, meter);
      if (toBlock < fromBlock) throw new Error("the hour gave an empty block range");
    } catch (error) {
      why = error && error.message ? error.message : String(error);
      console.log("candle block lookup failed: " + why);
      head = null;
    }
  }
  if (!head) {
    const nowSec = Math.floor(Date.now() / 1000);
    hourSec = Math.floor(nowSec / HOUR_SECONDS) * HOUR_SECONDS - HOUR_SECONDS;
  }
  const hour = isoHour(hourSec);

    // The clock comes first. Without the head block there is no hour to name.
  if (!head) {
    const text = "candle pick " + hour + " rpc_failed: " + why;
    await addNote(env, "buffy", text, "warn", "worker");
    return text;
  }

  // The pick comes next. A live pick is kept. When a source fails, the last good
  // pick is used and the line says so: an outage must not leave a hole.
  let picks = [];
  let refused = [];
  let pickWhy = "";
  let reusedAt = null;
  // Pools the live pick missed, taken from the stored pick. They still get a row.
  const extra = [];
  try {
    const found = await hunterPicks(meter);
    picks = found.picks;
    refused = found.refused;
  } catch (error) {
    pickWhy = error && error.message ? error.message : String(error);
    console.log("candle pick lookup failed: " + pickWhy);
  }
  const failedSources = refused.filter(function (r) { return /:source_unavailable$/.test(r); });
  if (pickWhy) {
    const stored = await lastPick(env);
    if (!stored.box) {
      const text =
        "candle pick " +
        hour +
        " rpc_failed: " +
        pickWhy +
        " (no stored pick to reuse" +
        (stored.error ? ": " + stored.error : "") +
        ")";
      await addNote(env, "buffy", text, "warn", "worker");
      return text;
    }
    picks = stored.box.picks;
    reusedAt = String(stored.box.at || "unknown");
    const text = "candle pick " + hour + " reused the pick stored at " + reusedAt + ": " + pickWhy;
    await addNote(env, "buffy", text, "warn", "worker");
    out.push(text);
  } else if (picks.length) {
    // A live pick can come back with fewer pools when one token's lookup fails.
    // The fuller stored pick then stays, so the outage fallback cannot shrink.
    const stored = await lastPick(env);
    if (stored.error) {
      const warn = "candle pick " + hour + " store_warn: " + stored.error;
      console.log(warn);
      await addNote(env, "buffy", warn, "warn", "worker");
      out.push(warn);
    }
    const box = stored.box;
    if (box && box.picks.length > picks.length) {
      const keptAt = String(box.at || "unknown");
      const text =
        "candle pick " +
        hour +
        " live pick has " +
        picks.length +
        " pool" +
        (picks.length === 1 ? "" : "s") +
        ", kept the fuller pick stored at " +
        keptAt +
        " (" +
        box.picks.length +
        " pools)" +
        (failedSources.length ? "; source_unavailable: " + failedSources.join(", ") : "");
      await addNote(env, "buffy", text, "warn", "worker");
      out.push(text);
      // The live pick missed a pool the stored pick has. That pool gets its row for
      // this hour from the stored pick, so the series has no hole for its token.
      const have = new Set(
        picks.map(function (p) {
          return String((p && p.address) || "").toLowerCase();
        })
      );
      for (let i = 0; i < box.picks.length; i = i + 1) {
        const old = box.picks[i];
        const key = String((old && old.address) || "").toLowerCase();
        if (!key || have.has(key)) continue;
        extra.push({ pick: old, storedAt: keptAt });
      }
    } else {
      try {
        await env.RELAY.put(PICK_KEY, JSON.stringify({ at: new Date().toISOString(), picks: picks }), {
          expirationTtl: PICK_TTL,
        });
      } catch (error) {
        const why = "pick:last write failed, candles continue: " + (error && error.message ? error.message : String(error));
        console.log(why);
        const warn = "candle pick " + hour + " store_failed: " + why;
        try {
          await addNote(env, "buffy", warn, "warn", "worker");
        } catch (noteError) {
          console.log("candle store warning not saved: " + (noteError && noteError.message ? noteError.message : String(noteError)));
        }
        out.push(warn);
      }
      if (failedSources.length) {
        const warn = "candle pick " + hour + " source_unavailable: " + failedSources.join(", ");
        console.log(warn);
        await addNote(env, "buffy", warn, "warn", "worker");
        out.push(warn);
      }
    }
  }
  if (!picks.length) {
    const text =
      "candle pick " +
      hour +
      " none: " +
      (refused.length ? refused.join(", ") : "no candidate passed the hunter rules");
    await addNote(env, "buffy", text, "warn", "worker");
    return text;
  }

  // Live picks come first, then the stored pools the live pick missed.
  const jobs = [];
  for (let i = 0; i < picks.length; i = i + 1) jobs.push({ pick: picks[i], storedAt: reusedAt });
  for (let i = 0; i < extra.length; i = i + 1) jobs.push(extra[i]);
  for (let i = 0; i < jobs.length; i = i + 1) {
    const pick = jobs[i].pick;
    const storedAt = jobs[i].storedAt;
    const label = pick.symbol + "/USDC " + pick.address;
    const key = CANDLE_PREFIX + hour + ":" + pick.address;

    // Read first. A key that is there is a fact already written for this hour.
    let seen = "";
    try {
      seen = (await env.RELAY.get(key)) || "";
    } catch (error) {
      const text = "candle " + label + " " + hour + " store_failed: " + (error && error.message ? error.message : error);
      console.log(text);
      await addNote(env, "buffy", text, "warn", "worker");
      out.push(text);
      continue;
    }
    if (seen) {
      out.push("candle " + label + " " + hour + " already stored");
      continue;
    }

    try {
      const metaResult = await poolMeta(env, meter, pick);
      const pool = Object.assign({ id: pick.address, address: pick.address, base: pick.symbol }, metaResult.meta);
      const built = await poolCandle(meter, pool, fromBlock, toBlock);
      if (built.swaps === 0) {
        // No Swap log means the pool is not a concentrated pool, or it was quiet.
        // The hunter refuses such a pool; here it gets a line and no row.
        const text = "candle " + label + " " + hour + " no swaps: no Swap log in the hour";
        await addNote(env, "buffy", text, "warn", "worker");
        out.push(text);
        continue;
      }
      const candle = built.candle;
      candle.hour = hour;
      candle.ts = Date.now();
      candle.pick = storedAt === null ? "live" : "reused";
      if (storedAt !== null) candle.pickStoredAt = storedAt;
      await env.RELAY.put(key, JSON.stringify(candle), { expirationTtl: CANDLE_TTL });
      const text =
        candleNote(candle) +
        (metaResult.warnings.length ? " warnings: " + metaResult.warnings.join(" | ") : "");
      await addNote(env, "buffy", text, "info", "worker");
      out.push(text);
    } catch (error) {
      const text =
        "candle " + label + " " + hour + " rpc_failed: " + (error && error.message ? error.message : String(error));
      console.log(text);
      try {
        await addNote(env, "buffy", text, "warn", "worker");
      } catch (noteError) {
        console.log("candle failure note not saved: " + (noteError && noteError.message ? noteError.message : String(noteError)));
      }
      out.push(text);
    }
  }

  return out.join(" | ");
}

/* ----------------------------------------------------------------- page */

function page(token) {
  const t = String(token || "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Honeycomb relay</title>
<style>
body{font:16px/1.45 system-ui,sans-serif;margin:0;padding:14px;background:#111;color:#eee}
h1{font-size:18px;margin:0 0 12px}
h2{font-size:15px;margin:18px 0 6px;opacity:.8}
#log{display:flex;flex-direction:column;gap:8px;margin-bottom:14px}
.m{padding:9px 11px;border-radius:10px;max-width:92%;white-space:pre-wrap;word-wrap:break-word}
.me{background:#1f4d3a;align-self:flex-end}
.bu{background:#233347;align-self:flex-start}
.alert{background:#4a1d1d;border:1px solid #8a3030}
.warn{background:#3a2f12;border:1px solid #6a5418}
.who{font-size:11px;opacity:.6;display:block;margin-bottom:3px}
textarea{width:100%;box-sizing:border-box;min-height:76px;padding:10px;border-radius:10px;border:1px solid #444;background:#1a1a1a;color:#eee;font:inherit}
button{margin-top:8px;width:100%;padding:12px;border:0;border-radius:10px;background:#2f7d5b;color:#fff;font:inherit}
#askbtn{background:#3a4f77}
#err{color:#ff9b9b;min-height:20px;font-size:13px;margin-top:8px}
#ans{margin-top:8px;padding:10px;border-radius:10px;background:#1c1c1c;border:1px solid #333;white-space:pre-wrap;word-wrap:break-word;font-size:15px}
</style></head><body>
<h1>Honeycomb relay</h1>
<div id="log"></div>
<textarea id="txt" placeholder="Write a note"></textarea>
<button id="send">Send</button>
<div id="err"></div>
<h2>Ask AI</h2>
<textarea id="ask" placeholder="Ask the model a question"></textarea>
<button id="askbtn">Ask AI</button>
<div id="ans" hidden></div>
<script>
var TOKEN = ${JSON.stringify(t)};
var API = { note: "/note", reply: "/reply", notes: "/notes", latest: "/latest", ai: "/ai", alert: "/alert" };
var log = document.getElementById("log");
var err = document.getElementById("err");
var txt = document.getElementById("txt");
var ask = document.getElementById("ask");
var ans = document.getElementById("ans");
var seenAlert = 0;
function show(m){
  var d = document.createElement("div");
  d.className = "m " + (m.from === "buffy" ? "bu" : "me");
  if (m.level === "alert") { d.className = "m bu alert"; d.setAttribute("role", "alert"); }
  if (m.level === "warn") d.className = "m bu warn";
  var w = document.createElement("span");
  w.className = "who";
  w.textContent = (m.level === "alert" ? "ALERT  " : m.level === "warn" ? "WARN  " : "") + m.from + "  " + new Date(m.ts).toLocaleTimeString();
  var b = document.createElement("span");
  b.textContent = m.text;
  d.appendChild(w); d.appendChild(b); log.appendChild(d);
  if (m.level === "alert" && m.ts > seenAlert) seenAlert = m.ts;
}
function load(){
  fetch(API.latest + "?token=" + encodeURIComponent(TOKEN)).then(function(r){ return r.json(); }).then(function(j){
    log.innerHTML = "";
    seenAlert = 0;
    (j.messages || j.notes || []).forEach(show);
    err.textContent = "";
    if (seenAlert > 0) document.title = "(!) Honeycomb relay";
    window.scrollTo(0, document.body.scrollHeight);
  }).catch(function(){
    err.textContent = "Could not load. Check the token in the link.";
  });
}
document.addEventListener("click", function(){ if (document.title !== "Honeycomb relay") document.title = "Honeycomb relay"; });
document.getElementById("send").addEventListener("click", function(){
  var t = txt.value.trim();
  if (!t) { err.textContent = "Type something first."; return; }
  fetch(API.note, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + TOKEN }, body: JSON.stringify({ from: "chenzo", text: t }) })
    .then(function(r){ if (!r.ok) throw new Error("status " + r.status); return r.json(); })
    .then(function(){ txt.value = ""; load(); })
    .catch(function(e){ err.textContent = "Send failed: " + e.message; });
});
document.getElementById("askbtn").addEventListener("click", function(){
  var q = ask.value.trim();
  if (!q) { err.textContent = "Type a question first."; return; }
  err.textContent = "";
  ans.hidden = false;
  ans.textContent = "Thinking...";
  fetch(API.ai, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + TOKEN }, body: JSON.stringify({ prompt: q }) })
    .then(function(r){ return r.json().then(function(j){ return { ok: r.ok, data: j }; }); })
    .then(function(res){
      if (!res.ok || !res.data.ok) {
        ans.textContent = "The AI call failed: " + (res.data.error || "unknown error");
        return;
      }
      ans.textContent = res.data.text || "(no answer)";
    })
    .catch(function(){ ans.textContent = "Cannot reach the relay. Check your connection."; });
});
load();
setInterval(load, 15000);
</script></body></html>`;
}

// Every route, in one place. fetch() below holds it, so one guard covers them all.
async function route(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/health") return json({ ok: true });

    if (path === "/" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      return new Response(page(url.searchParams.get("token")), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (path === "/note" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const r = await addNote(env, body.from, body.text, undefined, deviceOf(req));
      if (r.error) return json(r, 400);
      return json(r);
    }

    if (path === "/reply" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const r = await addNote(env, "buffy", body.text, undefined, deviceOf(req));
      if (r.error) return json(r, 400);
      return json(r);
    }

    // The short alert channel: a red message, with optional one-hour dedup by key.
    if (path === "/alert" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const text = String(body.text == null ? "" : body.text).trim();
      if (!text) return json({ ok: false, error: "text is empty" }, 400);
      const level = LEVELS.indexOf(body.level) >= 0 ? body.level : "alert";
      const key = typeof body.key === "string" ? body.key : "";
      const r = await raiseAlert(env, text, level, key, deviceOf(req));
      if (r.deduped) {
        return json(Object.assign({ ok: true, deduped: true }, r.warnings && r.warnings.length ? { partial: true, warnings: r.warnings } : {}));
      }
      if (r.error) return json({ ok: false, error: r.error }, 400);
      return json(
        Object.assign(
          { ok: true, deduped: false, id: r.note.id, ts: r.note.ts, level: r.note.level, text: r.note.text, device: r.note.device, pushed: r.pushed },
          r.warnings && r.warnings.length ? { partial: true, warnings: r.warnings } : {}
        )
      );
    }

    // The keeper says it is alive. The 5 minute cron checks this.
    if (path === "/heartbeat" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      const note = body && typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
      const ts = Date.now();
      const device = deviceOf(req);
      await env.RELAY.put(BEAT_KEY, JSON.stringify({ ts: ts, note: note, device: device }), { expirationTtl: 604800 });
      return json({ ok: true, ts: ts, note: note, device: device });
    }

    if (path === "/notes" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const sinceRaw = url.searchParams.get("since");
      const since = sinceRaw === null || sinceRaw === "" ? 0 : Number(sinceRaw);
      if (!Number.isFinite(since) || since < 0) return json({ ok: false, error: "since must be a number" }, 400);
      const found = await allNotes(env);
      const list = found.notes.filter(function (m) { return m.ts > since; });
      return json(
        Object.assign(
          {
            ok: true,
            messages: list,
            notes: list, // same list under the name older clients read
            next: list.length ? list[list.length - 1].ts : since,
          },
          found.warnings.length ? { partial: true, skipped: found.warnings.length, warnings: found.warnings } : {}
        )
      );
    }

    if (path === "/latest" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const found = await allNotes(env);
      const all = found.notes;
      const list = all.slice(Math.max(0, all.length - MAX_LIST));
      return json(
        Object.assign(
          { ok: true, messages: list, notes: list },
          found.warnings.length ? { partial: true, skipped: found.warnings.length, warnings: found.warnings } : {}
        )
      );
    }

    // The small ledger: one record per day, newest first.
    if (path === "/stats" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const wantRaw = url.searchParams.get("days");
      const want = wantRaw === null || wantRaw === "" ? 7 : Number(wantRaw);
      if (!Number.isFinite(want) || want < 1 || want > 30) return json({ ok: false, error: "days must be 1 to 30" }, 400);
      const names = (await listKeys(env, DAY_KEY_PREFIX)).sort().slice(-Math.floor(want));
      const records = [];
      const warnings = [];
      for (let i = names.length - 1; i >= 0; i = i - 1) {
        const raw = await env.RELAY.get(names[i]);
        if (raw === null || raw === undefined) continue;
        try {
          records.push(JSON.parse(raw));
        } catch (e) {
          const why = "damaged day record skipped: " + names[i] + ": " + (e && e.message ? e.message : String(e));
          console.log(why);
          warnings.push(why);
        }
      }
      return json(
        Object.assign(
          { ok: true, days: records.length, records: records },
          warnings.length ? { partial: true, skipped: warnings.length, warnings: warnings } : {}
        )
      );
    }

    // Send the report of the newest day record now. A send is an outward write, so the
    // token must be in the header. No KV write; no Idempotency-Key, so it always sends.
    if (path === "/report" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const names = (await listKeys(env, DAY_KEY_PREFIX)).sort();
      if (names.length === 0) return json({ ok: false, error: "no day record yet; the daily check writes one at 15:17 UTC" }, 404);
      const newestKey = names[names.length - 1];
      const raw = await env.RELAY.get(newestKey);
      let rec = null;
      if (raw === null || raw === undefined) {
        console.log("newest day record missing: " + newestKey);
      } else {
        try {
          rec = JSON.parse(raw);
        } catch (e) {
          console.log("newest day record damaged: " + newestKey + ": " + (e && e.message ? e.message : String(e)));
          rec = null;
        }
      }
      if (!rec) return json({ ok: false, error: "the newest day record is empty or damaged" }, 500);
      const built = buildReport(rec, "");
      const mailed = await sendReport(env, built, "");
      if (mailed.sent === "off") return json({ ok: false, sent: "off", error: "report sender is off: set RESEND_API_KEY and REPORT_TO as Worker secrets" }, 503);
      if (mailed.sent !== "sent") return json({ ok: false, sent: mailed.sent, day: built.day, detail: mailed.detail }, 502);
      return json({ ok: true, sent: "sent", day: built.day });
    }

    // The hourly candles. A read of what the 7 minute cron wrote, no KV access needed.
    if (path === "/candles" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const pool = (url.searchParams.get("pool") || "").trim();
      const from = (url.searchParams.get("from") || "").trim();
      const to = (url.searchParams.get("to") || "").trim();
      const hourOk = function (s) {
        return /^\d{4}-\d{2}-\d{2}(T\d{2}(:\d{2}(:\d{2})?)?Z?)?$/.test(s);
      };
      if (from && !hourOk(from)) return json({ ok: false, error: "from must be an hour like 2026-12-12T07:00:00Z" }, 400);
      if (to && !hourOk(to)) return json({ ok: false, error: "to must be an hour like 2026-12-12T08:00:00Z" }, 400);
      const names = await listKeys(env, CANDLE_PREFIX);
      const rows = [];
      const warnings = [];
      for (let i = 0; i < names.length; i = i + 1) {
        const hour = names[i].slice(CANDLE_PREFIX.length, CANDLE_PREFIX.length + 20);
        if (from && hour < from) continue;
        if (to && hour > to) continue;
        const raw = await env.RELAY.get(names[i]);
        if (raw === null || raw === undefined) continue;
        let rec;
        try {
          rec = JSON.parse(raw);
        } catch (e) {
          const why = "damaged candle row skipped: " + names[i] + ": " + (e && e.message ? e.message : String(e));
          console.log(why);
          warnings.push(why);
          continue;
        }
        if (pool) {
          const want = pool.toLowerCase();
          const hit = String(rec.pool || "").toLowerCase() === want || String(rec.poolAddress || "").toLowerCase() === want;
          if (!hit) continue;
        }
        rows.push(rec);
      }
      return json(
        Object.assign(
          { ok: true, count: rows.length, candles: rows },
          warnings.length ? { partial: true, skipped: warnings.length, warnings: warnings } : {}
        )
      );
    }

    if (path === "/ai/models" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      return json({
        ok: true,
        default: AI_MODEL,
        models: [
          { id: AI_MODEL, note: "Default chat model. /ai uses this one when you send no model id." },
          { id: AI_MODEL_SCOUT, note: "Bigger Meta chat model. Slower, good for longer answers." },
          { id: AI_MODEL_QWEN, note: "Qwen chat model. Good at code and short technical answers." },
          { id: EMBED_MODEL, note: "Embedding model. /embed turns text into 768 numbers per text." },
        ],
      });
    }

    if (path === "/ai" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const prompt = String(body.prompt == null ? "" : body.prompt).trim().slice(0, MAX_PROMPT);
      if (!prompt) return json({ ok: false, error: "prompt is empty" }, 400);
      const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : AI_MODEL;
      const system = typeof body.system === "string" ? body.system.trim() : "";
      if (!env.AI) return json({ ok: false, error: "The AI binding is missing. Check wrangler.toml." }, 502);
      try {
        const text = await askAI(env, model, system, prompt);
        return json({ ok: true, model: model, text: text });
      } catch (error) {
        const why = hideToken(error && error.message ? error.message : error, env.RELAY_TOKEN);
        return json({ ok: false, error: "AI call failed: " + why }, 502);
      }
    }

    if (path === "/embed" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      let list;
      if (Array.isArray(body.texts)) list = body.texts.map(function (t) { return String(t == null ? "" : t); });
      else if (typeof body.text === "string") list = [body.text];
      else return json({ ok: false, error: 'send {"text": "..."} or {"texts": ["...", "..."]}' }, 400);
      if (list.length === 0) return json({ ok: false, error: "no text given" }, 400);
      if (list.length > MAX_EMBED_TEXTS) return json({ ok: false, error: "at most " + MAX_EMBED_TEXTS + " texts per call" }, 400);
      list = list.map(function (t) { return t.slice(0, MAX_EMBED_CHARS); });
      if (list.every(function (t) { return t.trim().length === 0; })) return json({ ok: false, error: "text is empty" }, 400);
      if (!env.AI) return json({ ok: false, error: "The AI binding is missing. Check wrangler.toml." }, 502);
      try {
        const out = await env.AI.run(EMBED_MODEL, { text: list });
        if (!out || !Array.isArray(out.data)) throw new Error("no vectors came back");
        const vectors = out.data;
        if (vectors.length === 0) throw new Error("no vectors came back");
        return json({ ok: true, model: EMBED_MODEL, width: vectors[0].length, count: vectors.length, vectors: vectors });
      } catch (error) {
        const why = hideToken(error && error.message ? error.message : error, env.RELAY_TOKEN);
        return json({ ok: false, error: "embedding call failed: " + why }, 502);
      }
    }

    const known = ["/", "/note", "/reply", "/alert", "/heartbeat", "/notes", "/latest", "/stats", "/report", "/candles", "/health", "/ai", "/ai/models", "/embed"];
    if (known.indexOf(path) >= 0) return json({ ok: false, error: "method not allowed" }, 405);
    return json({ ok: false, error: "not found" }, 404);
}

export default {
  // One guard for the whole surface. A fault in KV, crypto or a header becomes one
  // JSON line with a 500, never an HTML error page, and the token is scrubbed.
  async fetch(req, env) {
    const started = Date.now();
    let res;
    try {
      res = await route(req, env);
    } catch (error) {
      const why = hideToken(error && error.message ? error.message : error, env && env.RELAY_TOKEN);
      console.log("relay route error: " + why);
      res = json({ ok: false, error: "relay error: " + why }, 500);
    }
    // One line per request, in JSON. It holds no token: only the route, the status,
    // the time taken and the device name.
    try {
      console.log(
        JSON.stringify({
          route: new URL(req.url).pathname,
          status: res.status,
          ms: Date.now() - started,
          device: deviceOf(req),
        })
      );
    } catch (error) {
      console.error("request log line failed: " + (error && error.message ? error.message : String(error)));
    }
    return res;
  },

  // Three crons share this handler, told apart by event.cron. The daily one reads the
  // chain and the balances, the hourly one writes the swap candles, the 5 minute one
  // watches the heartbeat. All three only read and write KV. Nothing here signs or sends.
  async scheduled(event, env, ctx) {
    const cron = event && event.cron ? String(event.cron) : WATCH_CRON;
    let work;
    if (cron === DAILY_CRON) work = keeperCheck(env);
    else if (cron === CANDLE_CRON) work = candleRun(env);
    else work = watchdog(env);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
    await work;
    return work;
  },
};
