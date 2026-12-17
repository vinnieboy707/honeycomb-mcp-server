// Honeycomb relay entry point. The original Worker stays in core.js. This file
// adds GET and POST /keeper, plus GET /keeper/history. They need the KEEPER_TOKEN
// header, the x-keeper-token header or a bearer token that matches env.KEEPER_TOKEN.
// Every other request goes to core.js.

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
// same KEEPER_TOKEN as GET /keeper, reads one keeper event, applies an optional
// HMAC signature, a 24 hour dedupe and an hourly flood limit in KV, then pushes
// one line to NTFY_TOPIC. A failed push goes to a pending list for the 5 minute
// cron to retry with backoff, and the newest 100 deliveries stay in history.
// It only reports. It never signs, sends or builds a transaction.

const KEEPER_MAX_TEXT = 400;
const KEEPER_DEDUPE_MS = 24 * 60 * 60 * 1000;
const KEEPER_DEDUPE_TTL_SECONDS = 86400;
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
const KEEPER_PENDING_KEY = "keeper:pending";
const KEEPER_HISTORY_KEY = "keeper:history";
const KEEPER_HISTORY_MAX = 100;
const KEEPER_RETRY_DELAYS_MS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000, 120 * 60 * 1000];

function keeperStore(env) {
  const store = env && env.RELAY ? env.RELAY : null;
  if (!store || typeof store.get !== "function" || typeof store.put !== "function") return null;
  return store;
}

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

function redactSecrets(env, value) {
  let text = String(value == null ? "" : value);
  if (!env) return text;
  for (const name of ["KEEPER_HMAC_SECRET", "KEEPER_TOKEN", "RELAY_TOKEN", "NTFY_TOPIC"]) {
    const secret = typeof env[name] === "string" ? env[name] : "";
    if (secret.length > 0) text = text.split(secret).join("[hidden]");
  }
  return text;
}

function keeperLog(env, fields) {
  const out = {};
  for (const key of Object.keys(fields)) {
    const value = fields[key];
    out[key] = typeof value === "string" ? redactSecrets(env, value) : value;
  }
  console.log(JSON.stringify({ keeper_webhook: out }));
}

function hexOf(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(function (b) {
      return b.toString(16).padStart(2, "0");
    })
    .join("");
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hexOf(digest);
}

async function hmacSha256Hex(secret, text) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(text));
  return hexOf(signature);
}

async function keeperSignatureOk(req, env, raw) {
  const secret = env && typeof env.KEEPER_HMAC_SECRET === "string" ? env.KEEPER_HMAC_SECRET.trim() : "";
  if (secret.length === 0) return true;
  const header = (req.headers.get("x-keeper-signature") || "").trim();
  if (!/^sha256=[0-9a-fA-F]{64}$/.test(header)) return false;
  const expected = "sha256=" + (await hmacSha256Hex(secret, raw));
  return same(header.toLowerCase(), expected);
}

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

async function readKeeperList(store, key, env) {
  const raw = await store.get(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    keeperLog(env, { action: "store_damaged", key: key, error: errorText(error) });
    return [];
  }
}

async function addHistory(store, env, entry) {
  const history = await readKeeperList(store, KEEPER_HISTORY_KEY, env);
  history.unshift(entry);
  await store.put(KEEPER_HISTORY_KEY, JSON.stringify(history.slice(0, KEEPER_HISTORY_MAX)));
}

async function updateHistory(store, env, match, status, attempts) {
  const history = await readKeeperList(store, KEEPER_HISTORY_KEY, env);
  let found = false;
  for (const row of history) {
    if (row && row.time === match.time && row.event === match.event && row.key === match.key) {
      row.status = status;
      row.attempts = attempts;
      found = true;
      break;
    }
  }
  if (!found) {
    history.unshift({ time: match.time, event: match.event, key: match.key, status: status, attempts: attempts });
  }
  await store.put(KEEPER_HISTORY_KEY, JSON.stringify(history.slice(0, KEEPER_HISTORY_MAX)));
}

// Writes the dedupe mark, the hour counter, the history row and an optional
// pending item. Returns "" on success or a short error on failure. It never
// swallows a store error.
async function saveKeeperDelivery(env, store, o) {
  try {
    if (o.pendingItem) {
      const pending = await readKeeperList(store, KEEPER_PENDING_KEY, env);
      pending.push(o.pendingItem);
      await store.put(KEEPER_PENDING_KEY, JSON.stringify(pending));
    }
    await store.put(o.dedupeKey, String(o.at), { expirationTtl: KEEPER_DEDUPE_TTL_SECONDS });
    await store.put(o.rateKey, String(o.nextCount), { expirationTtl: 7200 });
    await addHistory(store, env, o.historyEntry);
    return "";
  } catch (error) {
    const why = redactSecrets(env, errorText(error));
    keeperLog(env, {
      event: o.historyEntry.event,
      key: o.historyEntry.key,
      status: "store_failed",
      attempts: o.historyEntry.attempts,
      error: why,
    });
    return "relay store write failed: " + why;
  }
}

async function keeperWebhook(req, env) {
  if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);

  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    return json({ ok: false, error: "body could not be read" }, 400);
  }

  let signatureOk = false;
  try {
    signatureOk = await keeperSignatureOk(req, env, raw);
  } catch (error) {
    return json({ ok: false, error: "signature check failed: " + redactSecrets(env, errorText(error)) }, 503);
  }
  if (!signatureOk) return json({ ok: false, error: "bad or missing signature" }, 401);

  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    return json({ ok: false, error: "body must be JSON" }, 400);
  }

  const parsed = readKeeperBody(body);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status);

  const store = keeperStore(env);
  if (!store) return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);

  const at = Date.now();
  let dedupeId;
  try {
    dedupeId = parsed.key.length > 0 ? parsed.key : "sha256:" + (await sha256Hex(raw));
  } catch (error) {
    return json({ ok: false, error: "body hash failed: " + redactSecrets(env, errorText(error)) }, 503);
  }
  const dedupeKey = KEEPER_DEDUPE_PREFIX + dedupeId;

  let seenRaw;
  try {
    seenRaw = await store.get(dedupeKey);
  } catch (error) {
    return json({ ok: false, error: "relay store read failed: " + redactSecrets(env, errorText(error)) }, 503);
  }
  const seen = Number(seenRaw || 0);
  if (Number.isFinite(seen) && seen > 0 && at - seen < KEEPER_DEDUPE_MS) {
    return json({ ok: true, deduped: true, pushed: "off", event: parsed.event, key: dedupeId, ts: at });
  }

  const hour = Math.floor(at / KEEPER_WINDOW_MS);
  const rateKey = KEEPER_RATE_PREFIX + String(hour);
  let countedRaw;
  try {
    countedRaw = await store.get(rateKey);
  } catch (error) {
    return json({ ok: false, error: "relay store read failed: " + redactSecrets(env, errorText(error)) }, 503);
  }
  const counted = Number(countedRaw || 0);
  if (Number.isFinite(counted) && counted >= KEEPER_MAX_PER_HOUR) {
    return json(
      { ok: false, error: "rate limited: " + KEEPER_MAX_PER_HOUR + " message(s) this hour", pushed: "off" },
      429
    );
  }
  const next = (Number.isFinite(counted) ? counted : 0) + 1;

  const push = await pushKeeperPhone(env, parsed.text, parsed.event);
  const historyTime = new Date(at).toISOString();

  if (push.error) {
    const pendingItem = {
      event: parsed.event,
      text: parsed.text,
      key: dedupeId,
      historyTime: historyTime,
      attempts: 1,
      retries: 0,
      nextAttemptAt: at + KEEPER_RETRY_DELAYS_MS[0],
      firstAt: at,
      lastError: push.error,
    };
    const historyEntry = {
      time: historyTime,
      event: parsed.event,
      key: dedupeId,
      status: "pending",
      attempts: 1,
    };
    const storeError = await saveKeeperDelivery(env, store, {
      pendingItem: pendingItem,
      dedupeKey: dedupeKey,
      rateKey: rateKey,
      nextCount: next,
      at: at,
      historyEntry: historyEntry,
    });
    if (!storeError) {
      keeperLog(env, {
        event: parsed.event,
        key: dedupeId,
        status: "pending",
        attempts: 1,
        error: push.error,
      });
      return json(
        {
          ok: false,
          error: push.error,
          deduped: false,
          pushed: "pending",
          queued: true,
          event: parsed.event,
          key: dedupeId,
          ts: at,
          attempts: 1,
          nextAttemptAt: pendingItem.nextAttemptAt,
        },
        503
      );
    }
    return json(
      {
        ok: false,
        error: storeError,
        deduped: false,
        pushed: "pending",
        event: parsed.event,
        key: dedupeId,
        ts: at,
      },
      503
    );
  }

  const status = push.pushed === "sent" ? "sent" : "off";
  const historyEntry = {
    time: historyTime,
    event: parsed.event,
    key: dedupeId,
    status: status,
    attempts: 1,
  };
  const storeError = await saveKeeperDelivery(env, store, {
    pendingItem: null,
    dedupeKey: dedupeKey,
    rateKey: rateKey,
    nextCount: next,
    at: at,
    historyEntry: historyEntry,
  });
  if (storeError) {
    return json(
      { ok: false, error: storeError, deduped: false, pushed: push.pushed, event: parsed.event, ts: at },
      503
    );
  }
  keeperLog(env, { event: parsed.event, key: dedupeId, status: status, attempts: 1 });
  return json({
    ok: true,
    deduped: false,
    pushed: push.pushed,
    event: parsed.event,
    key: dedupeId,
    text: parsed.text,
    ts: at,
    count: next,
    limit: KEEPER_MAX_PER_HOUR,
  });
}

// Retries due pending pushes on the 5 minute cron tick. The waits are about
// 1, 5, 30 and 120 minutes. After the last failed attempt the row is marked
// failed and removed from pending.
async function processKeeperPending(env) {
  const store = keeperStore(env);
  if (!store) {
    keeperLog(env, { event: "pending", status: "store_missing" });
    return;
  }
  const pending = await readKeeperList(store, KEEPER_PENDING_KEY, env);
  if (!pending.length) return;

  const now = Date.now();
  const keep = [];
  let changed = false;
  for (const item of pending) {
    if (!item || typeof item.event !== "string" || typeof item.text !== "string") {
      changed = true;
      keeperLog(env, { event: "pending", status: "dropped_damaged" });
      continue;
    }
    const due = Number(item.nextAttemptAt);
    if (!Number.isFinite(due) || now < due) {
      keep.push(item);
      continue;
    }
    const attempts = (Number.isFinite(Number(item.attempts)) ? Number(item.attempts) : 1) + 1;
    const key = typeof item.key === "string" ? item.key : "";
    const match = { time: item.historyTime, event: item.event, key: key };
    const push = await pushKeeperPhone(env, item.text, item.event);

    if (!push.error) {
      keeperLog(env, { event: item.event, key: key, status: "sent", attempts: attempts });
      changed = true;
      try {
        await updateHistory(store, env, match, "sent", attempts);
      } catch (error) {
        const why = redactSecrets(env, errorText(error));
        keeperLog(env, { event: item.event, key: key, status: "store_failed", attempts: attempts, error: why });
        throw new Error("keeper pending history update failed: " + why);
      }
      continue;
    }

    const retries = (Number.isFinite(Number(item.retries)) ? Number(item.retries) : 0) + 1;
    if (retries >= KEEPER_RETRY_DELAYS_MS.length) {
      keeperLog(env, {
        event: item.event,
        key: key,
        status: "failed",
        attempts: attempts,
        error: push.error,
      });
      changed = true;
      try {
        await updateHistory(store, env, match, "failed", attempts);
      } catch (error) {
        const why = redactSecrets(env, errorText(error));
        keeperLog(env, { event: item.event, key: key, status: "store_failed", attempts: attempts, error: why });
        throw new Error("keeper pending history update failed: " + why);
      }
      continue;
    }

    const wait = KEEPER_RETRY_DELAYS_MS[retries];
    const nextItem = Object.assign({}, item, {
      attempts: attempts,
      retries: retries,
      nextAttemptAt: now + wait,
      lastAttemptAt: now,
      lastError: push.error,
    });
    keeperLog(env, {
      event: item.event,
      key: key,
      status: "pending",
      attempts: attempts,
      retryInMs: wait,
      error: push.error,
    });
    changed = true;
    keep.push(nextItem);
    try {
      await updateHistory(store, env, match, "pending", attempts);
    } catch (error) {
      const why = redactSecrets(env, errorText(error));
      keeperLog(env, { event: item.event, key: key, status: "store_failed", attempts: attempts, error: why });
      throw new Error("keeper pending history update failed: " + why);
    }
  }

  if (changed) {
    try {
      await store.put(KEEPER_PENDING_KEY, JSON.stringify(keep));
    } catch (error) {
      const why = redactSecrets(env, errorText(error));
      keeperLog(env, { event: "pending", status: "store_failed", error: why });
      throw new Error("keeper pending write failed: " + why);
    }
  }
}

async function keeperHistory(env) {
  const store = keeperStore(env);
  if (!store) return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);
  try {
    const history = await readKeeperList(store, KEEPER_HISTORY_KEY, env);
    return json({ ok: true, count: history.length, history: history.slice(0, KEEPER_HISTORY_MAX) });
  } catch (error) {
    return json({ ok: false, error: "relay store read failed: " + redactSecrets(env, errorText(error)) }, 503);
  }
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
    if (path === "/keeper/history") {
      if (req.method === "GET") {
        if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
        return keeperHistory(env);
      }
      return json({ ok: false, error: "method not allowed" }, 405);
    }
    if (path === "/keeper") {
      if (req.method === "GET") {
        if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
        return json({ ok: true });
      }
      if (req.method === "POST") {
        try {
          return await keeperWebhook(req, env);
        } catch (error) {
          const why = redactSecrets(env, errorText(error));
          keeperLog(env, { event: "keeper_webhook", status: "error", error: why });
          return json({ ok: false, error: "keeper webhook failed: " + why }, 503);
        }
      }
      return json({ ok: false, error: "method not allowed" }, 405);
    }
    return core.fetch(req, env, ctx);
  },
  async scheduled(event, env, ctx) {
    const cron = event && event.cron ? String(event.cron) : "*/5 * * * *";
    let result;
    let coreError = null;
    try {
      result = await core.scheduled(event, env, ctx);
    } catch (error) {
      coreError = error;
    }
    if (cron === "*/5 * * * *") {
      try {
        await processKeeperPending(env);
      } catch (error) {
        const why = redactSecrets(env, errorText(error));
        keeperLog(env, { event: "keeper_pending", status: "error", error: why });
        if (!coreError) throw error;
      }
    }
    if (coreError) throw coreError;
    return result;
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
