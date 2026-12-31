// PURPOSE: Honeycomb relay: a small message mailbox on Cloudflare Workers.
// Honeycomb relay: a small message mailbox on Cloudflare Workers.
// Two readers (Chenzo on the phone page, buffy from the cloud) share one KV namespace.
// It also has Workers AI helpers (/ai, /embed), an alert channel (/alert, /heartbeat),
// a 5 minute keeper watchdog, a daily read-only keeper check with a small ledger, and
// an hourly swap candle for the two Base pools the hunter uses, and an optional
// daily report mail through Resend, so the clock runs with no machine on.
// It never reaches vdizzle, never signs or sends a transaction and holds no wallet
// key. Its one key is the project loop's Ed25519 device key (RELAY_DEVICE_KEY, a
// Worker secret), used only to sign its own copies to relay-agent as an approved
// device; see "project loop" below.

import { reportError } from "./report.js";
const PREFIX = "msg:";
const MAX_TEXT = 4000;
export const MAX_LIST = 50;

// @cf/meta/llama-3.1-8b-instruct was deprecated on 2026-05-30, so it is not used.
export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const AI_MODEL_SCOUT = "@cf/meta/llama-4-scout-17b-16e-instruct";
export const AI_MODEL_QWEN = "@cf/qwen/qwen2.5-coder-32b-instruct";
export const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";
export const MAX_PROMPT = 8000;
const MAX_TOKENS = 1200;
export const MAX_EMBED_TEXTS = 20;
export const MAX_EMBED_CHARS = 4000;

export const LEVELS = ["alert", "warn", "info"];

// The watchdog runs every 5 minutes and looks at the last heartbeat.
export const DAILY_CRON = "17 15 * * *";
export const WATCH_CRON = "*/5 * * * *";
export const BEAT_KEY = "beat:last";
export const BEAT_STALE_MS = 10 * 60 * 1000;
const ALERT_KEY_PREFIX = "alert:";
const ALERT_DEDUP_MS = 60 * 60 * 1000;
export const OUTBOUND_TIMEOUT_MS = 10_000;
export const DAY_KEY_PREFIX = "day:";

// The project loop (chronos-console server/migrations/2026-12-14-project-loop.sql).
// After a message is stored, one copy goes to the relay-agent function, which writes it
// through loop_event_write as project "relay". relay-agent accepts only a call signed by
// an approved device, so the Worker signs each copy as its own device: Ed25519 over
// `${ts}.${body}` with the headers x-device-pub, x-chronos-ts and x-chronos-sig, the
// same scheme as supabase/functions/relay-agent/index.ts. It runs only when
// RELAY_AGENT_URL (https), RELAY_DEVICE_KEY and RELAY_DEVICE_PUB are all set, it never
// holds up or fails the request, and it spends one KV write only when it fails, on the
// day's failure counter that /stats shows. The key is never written to KV or a log.
export const PROJECT_DEFAULT = "relay";
export const PROJECT_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;
const LOOP_TABLE = "project_events";
export const LOOP_KINDS = { note: "owner_note", reply: "owner_reply", alert: "alert", heartbeat: "heartbeat" };
export const LOOP_SEVERITY = { alert: "error", warn: "warn", info: "info" };
const LOOP_TIMEOUT_MS = 3000;
export const LOOP_FAIL_PREFIX = "loopfail:";
const LOOP_FAIL_TTL = 2592000; // 30 days, the longest /stats window
const LOOP_MAX_SUBJECT = 200;
const LOOP_MAX_PAYLOAD = 7000; // characters of JSON; the function allows 8000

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
export const CANDLE_CRON = "7 * * * *";
export const CANDLE_PREFIX = "candle:";
export const SWAP_TOPIC = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";
export const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
export const HUNTER_SEARCH = "https://api.dexscreener.com/latest/dex/search?q=";
export const HUNTER_QUERY = "USDC base";
export const HUNTER_POOLS = "https://api.geckoterminal.com/api/v2/networks/base/tokens/";
export const HUNTER_MIN_LIQUIDITY = 100000;
export const HUNTER_MIN_VOLUME = 250000;
export const CANDLE_MAX_POOLS = 3; // three pools keep one run under 50 subrequests on the free plan
export const POOL_META_PREFIX = "poolmeta:";
export const POOL_META_TTL = 7776000; // 90 days, the same life as a candle
export const PICK_KEY = "pick:last";
export const PICK_TTL = 7776000; // 90 days, so a failed source cannot resurrect a dead pool
export const SELECTOR_TOKEN0 = "0x0dfe1681";
export const SELECTOR_TOKEN1 = "0xd21220a7";
export const SELECTOR_DECIMALS = "0x313ce567";
export const SELECTOR_FEE = "0xddca3f43";
export const HOUR_SECONDS = 3600;
export const BLOCK_SECONDS = 2; // the first guess only; the real rate is read from the chain
export const CANDLE_CHUNK_BLOCKS = 6000;
export const CANDLE_MAX_CHUNKS = 6; // 36000 blocks, about two hours. A wider window is cut, and the note says so.
export const CANDLE_TTL = 7776000; // 90 days, the same life as a day record

// Balance guards, in wei. 200000000000000 = 0.0002 ETH.
export const OPERATOR_MIN_WEI = BigInt("200000000000000");
export const OWNER_MIN_WEI = BigInt("200000000000000");
export const GAS_LOW_GWEI = 0.01;

// The check reads Base through public RPC endpoints. Read only.
export const RPC_URLS = ["https://base-rpc.publicnode.com", "https://mainnet.base.org"];
export const KEEPER_LOGS = "0xb157626af1afc4438222895540fad665d97c807d";
export const KEEPER_OPERATOR = "0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f";
export const KEEPER_OWNER = "0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a";
export const KEEPER_DEPTH = 3000;

// Aave V3 Pool on Base, and the LiquidationCall event signature.
export const AAVE_POOL = "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5";
export const LIQ_TOPIC = "0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286";
export const DAY_BLOCKS = 43200; // about 24 hours on Base
export const CHUNK_BLOCKS = 2000;
export const OPERATOR_LOWER = KEEPER_OPERATOR.toLowerCase();

export function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length || x.length === 0) return false;
  let d = 0;
  for (let i = 0; i < x.length; i = i + 1) d = d | (x[i] ^ y[i]);
  return d === 0;
}

export async function tokenOk(req, env, allowQuery) {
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

export async function readBody(req, env) {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch (e) {
    await reportError(e, { env: env, route: "readBody", source: "src/core-base.js:161" });
    console.log("request body rejected: " + (e && e.message ? e.message : String(e)));
  }
  return null;
}

// The device names itself in X-Relay-Device. Anything outside a-z, 0-9 and one
// dash becomes "unknown", so a header can never smuggle in a script or a space.
export function deviceOf(req) {
  const raw = (req.headers.get("x-relay-device") || "").trim().toLowerCase().slice(0, 32);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(raw)) return "unknown";
  return raw;
}

export async function addNote(env, from, text, level, device, project) {
  if (typeof text !== "string") return { error: "text must be a string" };
  const body = text.trim();
  if (body.length === 0) return { error: "text is empty" };
  if (from !== "chenzo" && from !== "buffy") return { error: 'from must be "chenzo" or "buffy"' };
  const lvl = LEVELS.indexOf(level) >= 0 ? level : "info";
  const ts = Date.now();
  const id = pad(ts, 13) + "-" + randomHex(3);
  const dev = typeof device === "string" && device.length > 0 ? device : "unknown";
  const proj = typeof project === "string" && PROJECT_PATTERN.test(project) ? project : PROJECT_DEFAULT;
  const rec = { id: id, from: from, text: body.slice(0, MAX_TEXT), ts: ts, level: lvl, device: dev, project: proj };
  await env.RELAY.put(PREFIX + id, JSON.stringify(rec));
  return { ok: true, id: rec.id, from: rec.from, text: rec.text, ts: rec.ts, level: rec.level, device: rec.device, project: rec.project };
}

export async function listKeys(env, prefix) {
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

export async function allNotes(env) {
  const names = await listKeys(env, PREFIX);
  const out = [];
  const warnings = [];
  for (let i = 0; i < names.length; i = i + 1) {
    const raw = await env.RELAY.get(names[i]);
    if (raw === null || raw === undefined) continue;
    try {
      out.push(JSON.parse(raw));
    } catch (e) {
      await reportError(e, { env: env, route: "allNotes", source: "src/core-base.js:228" });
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

/* -------------------------------------------------------- project loop */

// The function address, or "" when the loop is off. Off unless the address and both
// device values are set, and only an https address counts. The key itself is checked
// when the first copy is signed; a bad key is a counted failure, not a crash.
export function loopTarget(env) {
  const raw = env && typeof env.RELAY_AGENT_URL === "string" ? env.RELAY_AGENT_URL.trim() : "";
  if (raw.length === 0 || !deviceConfigured(env)) return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : "";
  } catch (e) {
    void reportError(e, { env: env, route: "loopTarget", source: "src/core-base.js:253" });
    console.log("project loop URL invalid, loop is off");
    return "";
  }
}

// The Worker's own device. RELAY_DEVICE_PUB is the base64 SPKI public key that the
// portal approved (public.devices.pubkey). RELAY_DEVICE_KEY is its private half, PKCS8,
// as the PEM file scripts/worker-device.mjs writes or as one base64 line.
const DEVICE_PUB_PATTERN = /^[A-Za-z0-9+/=]{40,120}$/;
const LOOP_ENC = new TextEncoder();
let loopSigner = null; // { src, pub, key }: the imported key, cached per isolate, never exported

function deviceConfigured(env) {
  const key = env && typeof env.RELAY_DEVICE_KEY === "string" ? env.RELAY_DEVICE_KEY.trim() : "";
  const pub = env && typeof env.RELAY_DEVICE_PUB === "string" ? env.RELAY_DEVICE_PUB.trim() : "";
  return key.length > 0 && DEVICE_PUB_PATTERN.test(pub);
}

function base64Bytes(text) {
  return Uint8Array.from(atob(text), function (c) { return c.charCodeAt(0); });
}

function base64Text(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i = i + 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

// A failure whose message is one short word, safe for the counter and the log.
function loopFailure(why) {
  const e = new Error(why);
  e.loopWhy = why;
  return e;
}

// Import the key once per isolate, and prove once that it matches RELAY_DEVICE_PUB:
// a mismatched pair would only ever earn 401s, so it fails here with its own reason.
async function deviceSigner(env) {
  const src = env.RELAY_DEVICE_KEY.trim();
  const pub = env.RELAY_DEVICE_PUB.trim();
  if (loopSigner && loopSigner.src === src && loopSigner.pub === pub) return loopSigner;
  let key;
  let check;
  try {
    const body = src.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    key = await crypto.subtle.importKey("pkcs8", base64Bytes(body), { name: "Ed25519" }, false, ["sign"]);
    check = await crypto.subtle.importKey("spki", base64Bytes(pub), { name: "Ed25519" }, false, ["verify"]);
  } catch (e) {
    await reportError(e, { env: env, route: "deviceSigner", source: "src/core-base.js:302" });
    throw loopFailure("device key unreadable");
  }
  const probe = LOOP_ENC.encode("relay-worker device check");
  const sig = await crypto.subtle.sign("Ed25519", key, probe);
  if (!(await crypto.subtle.verify("Ed25519", check, sig, probe))) throw loopFailure("device key mismatch");
  loopSigner = { src: src, pub: pub, key: key };
  return loopSigner;
}

// The three headers relay-agent checks, over the exact body text that is sent.
export async function signLoopBody(env, raw, now) {
  const signer = await deviceSigner(env);
  const ts = String(typeof now === "number" ? now : Date.now());
  const sig = await crypto.subtle.sign("Ed25519", signer.key, LOOP_ENC.encode(ts + "." + raw));
  return { "x-device-pub": signer.pub, "x-chronos-ts": ts, "x-chronos-sig": base64Text(sig) };
}

// One loop event from one stored message. The payload keeps the message id, the
// sender, the device, the project the message is about and the text, cut so the
// JSON stays under the function's limit.
export function loopRow(kind, severity, subject, key, payload) {
  const p = Object.assign({}, payload);
  if (typeof p.text === "string" && JSON.stringify(p).length > LOOP_MAX_PAYLOAD) {
    p.text = p.text.slice(0, 500);
    p.text_cut = true;
  }
  return {
    kind: kind,
    severity: severity,
    subject: String(subject || kind).slice(0, LOOP_MAX_SUBJECT),
    payload: p,
    idempotency_key: String(key).slice(0, 128),
  };
}

// Count one failed copy on the day's key. This is the only KV write the loop makes.
async function countLoopFailure(env, why) {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const store = LOOP_FAIL_PREFIX + day;
    let rec = null;
    try {
      rec = JSON.parse((await env.RELAY.get(store)) || "null");
    } catch (e) {
      await reportError(e, { env: env, route: "countLoopFailure", source: "src/core-base.js:346" });
      console.log("loop failure counter damaged: " + (e && e.message ? e.message : String(e)));
      rec = null;
    }
    const count = rec && Number.isFinite(rec.count) ? rec.count + 1 : 1;
    await env.RELAY.put(store, JSON.stringify({ day: day, count: count, last_why: why, last_at: Date.now() }), {
      expirationTtl: LOOP_FAIL_TTL,
    });
  } catch (e) {
    await reportError(e, { env: env, route: "countLoopFailure", source: "src/core-base.js:354" });
    console.log("loop failure counter not saved: " + (e && e.message ? e.message : String(e)));
  }
}

// Sign and POST one row to relay-agent with a short timeout. Answers "sent" or the
// reason it failed. The reason is a short word, never a header, a key or a body.
async function sendLoop(env, target, row) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, LOOP_TIMEOUT_MS);
  let why = "";
  try {
    const raw = JSON.stringify({ table: LOOP_TABLE, rows: [row] });
    const signed = await signLoopBody(env, raw);
    const res = await fetch(target, {
      method: "POST",
      headers: Object.assign({ "content-type": "application/json" }, signed),
      body: raw,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      why = "http " + res.status;
    } else {
      const body = await res.json();
      const first = body && Array.isArray(body.results) ? body.results[0] : null;
      if (!first || first.ok !== true) {
        const code = first && typeof first.code === "string" ? first.code.replace(/[^a-z0-9_]/gi, "").slice(0, 40) : "no result";
        why = "refused " + code;
      }
    }
  } catch (error) {
    await reportError(error, { env: env, route: "sendLoop", source: "src/core-base.js:384" });
    why = error && error.loopWhy ? error.loopWhy : error && error.name === "AbortError" ? "timeout" : "error";
    console.log("project loop send failed: " + why);
  } finally {
    clearTimeout(timer);
  }
  if (why) await countLoopFailure(env, why);
  return why || "sent";
}

// Fire and forget. The request has its answer already; the copy runs under
// ctx.waitUntil, so a slow or dead function can never hold up or fail the request.
// Answers "off", "queued" or "skipped" for the request's own answer.
export function toLoop(env, ctx, row) {
  if (!row) return "skipped";
  const target = loopTarget(env);
  if (!target) return "off";
  const work = sendLoop(env, target, row).catch(function (error) {
    void reportError(error, { env: env, route: "toLoop", source: "src/core-base.js:401" });
    return "error";
  });
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
  return "queued";
}

/* ------------------------------------------------------------- alerts */

// Write an alert as a normal message. A dedup key stops repeats for one hour.
export async function raiseAlert(env, text, level, dedupKey, device) {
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
    await reportError(error, { env: env, route: "notify", source: "src/core-base.js:467" });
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
  // eslint-disable-next-line no-control-regex -- control characters are stripped from a display name on purpose
  const m = /^[^<>"\x00-\x1f\x7f\u2028\u2029,;@]*<([^<>\s]+)>$/.exec(f);
  if (m && EMAIL_RE.test(m[1])) return f;
  return EMAIL_RE.test(f) ? f : REPORT_FROM_DEFAULT;
}

// Build the report from the day record the keeper check writes. With no record, the
// report says the check failed and quotes the failure line. Plain text, no token.
export function buildReport(rec, failure) {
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
export async function sendReport(env, report, idempotencyKey) {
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
      await reportError(e, { env: env, route: "sendReport", source: "src/core-base.js:585" });
      detail = "response body was not JSON: " + (e && e.message ? e.message : String(e));
      console.log("report send failed: " + hideToken(detail, key).slice(0, 300));
    }
    const safeDetail = hideToken(detail, key).slice(0, 300);
    console.log("report send failed: HTTP " + res.status + (safeDetail ? ": " + safeDetail : ""));
    return { sent: "http " + res.status, detail: safeDetail };
  } catch (error) {
    await reportError(error, { env: env, route: "sendReport", source: "src/core-base.js:592" });
    const why = hideToken(error && error.message ? error.message : String(error), key).slice(0, 300);
    console.log("report send failed: " + why);
    return { sent: "error", detail: why };
  }
}

/* ------------------------------------------------------------------ AI */

export function hideToken(message, token) {
  const text = String(message == null ? "" : message);
  if (typeof token === "string" && token.length > 0) return text.split(token).join("[hidden]");
  return text;
}

export async function askAI(env, model, system, prompt) {
  const messages = [];
  if (system.length > 0) messages.push({ role: "system", content: system.slice(0, MAX_PROMPT) });
  messages.push({ role: "user", content: prompt });
  const out = await env.AI.run(model, { messages: messages, max_tokens: MAX_TOKENS });
  if (typeof out === "string") return out;
  if (out && typeof out.response === "string") return out.response;
  return JSON.stringify(out);
}

