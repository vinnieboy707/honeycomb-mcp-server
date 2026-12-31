// PURPOSE: Honeycomb relay entry point. The original Worker stays in core.js. This file.
// Honeycomb relay entry point. The original Worker stays in core.js. This file
// adds GET and POST /keeper, GET /keeper/history, POST /keeper/replay and
// POST /keeper/pause. They need the KEEPER_TOKEN header, the x-keeper-token
// header or a bearer token that matches env.KEEPER_TOKEN. Every other request
// goes to core.js.

import { reportError } from "./report.js";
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

/* ---------------------------------------------------------- errors route */

// GET /errors?since=<ISO timestamp>. Reads public.error_log rows newer than
// since, newest first, and falls back to public.cell_log only when error_log
// does not exist. It checks RELAY_TOKEN.
//
// POST /errors writes one validated error row to public.error_log with the
// same RELAY_TOKEN guard. It answers 201 with the row id or 502 with the reason.
// Neither method echoes the token or the key.

const ERRORS_MAX_ROWS = 500;
const ERRORS_MAX_BODY = 16384;
const ERRORS_REQUIRED_FIELDS = ["project", "kind", "severity", "subject", "detail", "source"];
const ERRORS_SEVERITIES = ["info", "warn", "error", "critical"];
const ERRORS_STATUSES = ["new", "seen", "closed"];
const ERRORS_KEY_NAMES = [
  "SUPABASE_SECRET_KEY",
  "SERVICE_ROLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SERVICE_KEY",
  "SUPABASE_KEY",
];

function relayTokenOk(req, env) {
  const want = env.RELAY_TOKEN || "";
  if (want.length === 0) return false;
  const head = req.headers.get("authorization") || "";
  const bearer = head.toLowerCase().startsWith("bearer ") ? head.slice(7).trim() : "";
  return bearer.length > 0 && same(bearer, want);
}

function errorsKeyOf(env) {
  for (const name of ERRORS_KEY_NAMES) {
    const value = env && typeof env[name] === "string" ? env[name].trim() : "";
    if (value !== "") return value;
  }
  return "";
}

function errorsSafeText(text, key) {
  return String(text).split(key).join("[redacted]").slice(0, 240);
}

async function readErrorTable(url, table, since, key, env) {
  const query =
    "?select=*&order=ts.desc&ts=gt." + encodeURIComponent(since) + "&limit=" + ERRORS_MAX_ROWS;
  let res;
  try {
    res = await fetch(url + "/rest/v1/" + table + query, {
      method: "GET",
      headers: { apikey: key, authorization: "Bearer " + key, accept: "application/json" },
    });
  } catch (error) {
    await reportError(error, { env: env, route: "readErrorTable", source: "src/index.js:88" });
    const why = error && error.message ? error.message : String(error);
    console.log("errors route fetch failed: " + errorsSafeText(why, key));
    return { ok: false, status: 0, missing: false, error: "unreachable: " + errorsSafeText(why, key) };
  }
  const body = await res.text();
  if (res.status < 200 || res.status >= 300) {
    const missing = res.status === 404 || /PGRST205|does not exist|Could not find the table/i.test(body);
    return {
      ok: false,
      status: res.status,
      missing: missing,
      error: "http " + res.status + ": " + errorsSafeText(body, key),
    };
  }
  let rows;
  try {
    rows = JSON.parse(body || "[]");
  } catch (error) {
    await reportError(error, { env: env, route: "readErrorTable", source: "src/index.js:106" });
    console.log("errors route response was not JSON: " + errorsSafeText(error && error.message ? error.message : error, key));
    return { error: "response is not JSON" };
  }
  if (!Array.isArray(rows)) return { error: "response is not an array" };
  return { ok: true, table: table, rows: rows };
}

async function errorsRead(env, since) {
  const url = env.SUPABASE_URL.trim().replace(/\/$/, "");
  const key = errorsKeyOf(env);
  const first = await readErrorTable(url, "error_log", since, key, env);
  if (first.ok) return first;
  if (!first.missing) return first;
  return readErrorTable(url, "cell_log", since, key, env);
}

function errorsPacificTime(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
  return (
    get("year") + "-" + get("month") + "-" + get("day") + " " + get("hour") + ":" + get("minute") + ":" + get("second") + " " + get("timeZoneName")
  );
}

function errorsWriteRow(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { error: "body must be a JSON object" };
  }
  for (const name of ERRORS_REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, name) || body[name] === undefined || body[name] === null) {
      return { error: "missing " + name };
    }
  }
  const text = (name) => (typeof body[name] === "string" ? body[name].trim() : "");
  const project = text("project");
  const kind = text("kind");
  const subject = text("subject");
  const source = text("source");
  if (!/^[a-z][a-z0-9_-]{0,62}$/.test(project)) return { error: "invalid project" };
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(kind)) return { error: "invalid kind" };
  if (!ERRORS_SEVERITIES.includes(body.severity)) return { error: "invalid severity" };
  if (subject === "") return { error: "invalid subject" };
  if (source === "") return { error: "invalid source" };
  if (typeof body.detail !== "object" || Array.isArray(body.detail)) return { error: "invalid detail" };
  const status = body.status === undefined ? "new" : body.status;
  if (!ERRORS_STATUSES.includes(status)) return { error: "invalid status" };
  const readAt =
    typeof body.read_at_pt === "string" && body.read_at_pt.trim() !== ""
      ? body.read_at_pt.trim()
      : errorsPacificTime(new Date());
  const signature =
    typeof body.signature === "string" && body.signature.trim() !== ""
      ? body.signature.trim()
      : project + ":" + kind + ":" + subject.toLowerCase().slice(0, 160);
  return {
    row: {
      project: project,
      kind: kind,
      severity: body.severity,
      subject: subject.slice(0, 500),
      detail: body.detail,
      source: source,
      read_at_pt: readAt,
      status: status,
      signature: signature,
      solomon_feedback_ref: typeof body.solomon_feedback_ref === "string" ? body.solomon_feedback_ref : null,
    },
  };
}

async function writeErrorTable(url, key, row, env) {
  let res;
  try {
    res = await fetch(url + "/rest/v1/error_log", {
      method: "POST",
      headers: {
        apikey: key,
        authorization: "Bearer " + key,
        "content-type": "application/json",
        prefer: "return=representation",
      },
      body: JSON.stringify(row),
    });
  } catch (error) {
    await reportError(error, { env: env, route: "writeErrorTable", source: "src/index.js:200" });
    const why = error && error.message ? error.message : String(error);
    console.log("errors write fetch failed: " + errorsSafeText(why, key));
    return { ok: false, error: "unreachable: " + errorsSafeText(why, key) };
  }
  const raw = await res.text();
  if (res.status < 200 || res.status >= 300) {
    return { ok: false, error: "http " + res.status + ": " + errorsSafeText(raw, key) };
  }
  let data;
  try {
    data = JSON.parse(raw || "null");
  } catch (error) {
    await reportError(error, { env: env, route: "writeErrorTable", source: "src/index.js:212" });
    console.log("errors write response was not JSON: " + errorsSafeText(error && error.message ? error.message : error, key));
    return { ok: false, error: "response is not JSON" };
  }
  const rowOut = Array.isArray(data) ? data[0] : data;
  if (!rowOut || typeof rowOut !== "object" || rowOut.id === undefined || rowOut.id === null) {
    return { ok: false, error: "response has no row id" };
  }
  return { ok: true, id: rowOut.id };
}

async function errorsWriteRoute(req, env) {
  if (!relayTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  const declared = Number(req.headers.get("content-length") || "");
  if (Number.isFinite(declared) && declared > ERRORS_MAX_BODY) {
    return json({ ok: false, error: "body too large" }, 413);
  }
  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    await reportError(error, { env: env, route: "errorsWriteRoute", source: "src/index.js:232" });
    return json({ ok: false, error: "body could not be read" }, 400);
  }
  if (new TextEncoder().encode(raw).length > ERRORS_MAX_BODY) {
    return json({ ok: false, error: "body too large" }, 413);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "errorsWriteRoute", source: "src/index.js:241" });
    return json({ ok: false, error: "body must be JSON" }, 400);
  }
  const checked = errorsWriteRow(body);
  if (checked.error) return json({ ok: false, error: checked.error }, 400);
  const supabaseUrl = env && typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim().replace(/\/$/, "") : "";
  if (!/^https:\/\//.test(supabaseUrl)) {
    return json({ ok: false, error: "SUPABASE_URL is not set or is not https" }, 500);
  }
  const key = errorsKeyOf(env);
  if (key === "") return json({ ok: false, error: "no Supabase key in the relay env" }, 500);
  let result;
  try {
    result = await writeErrorTable(supabaseUrl, key, checked.row, env);
  } catch (error) {
    await reportError(error, { env: env, route: "errorsWriteRoute", source: "src/index.js:255" });
    const why = errorsSafeText(error && error.message ? error.message : String(error), key);
    console.log("errors write failed: " + why);
    return json({ ok: false, error: "write failed: " + why }, 502);
  }
  if (!result.ok) return json({ ok: false, error: result.error || "write failed" }, 502);
  return json({ ok: true, id: result.id }, 201);
}

async function errorsRoute(req, env) {
  if (req.method !== "GET") return json({ ok: false, error: "method not allowed" }, 405);
  if (!relayTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
  const rawSince = new URL(req.url).searchParams.get("since") || "";
  const when = new Date(rawSince);
  if (rawSince === "" || Number.isNaN(when.getTime())) {
    return json({ ok: false, error: "since must be an ISO timestamp" }, 400);
  }
  const supabaseUrl = env && typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim().replace(/\/$/, "") : "";
  if (!/^https:\/\//.test(supabaseUrl)) {
    return json({ ok: false, error: "SUPABASE_URL is not set or is not https" }, 500);
  }
  const key = errorsKeyOf(env);
  if (key === "") return json({ ok: false, error: "no Supabase key in the relay env" }, 500);
  const since = when.toISOString();
  let result;
  try {
    result = await errorsRead(env, since);
  } catch (error) {
    await reportError(error, { env: env, route: "errorsRoute", source: "src/index.js:282" });
    const why = errorsSafeText(error && error.message ? error.message : String(error), key);
    console.log("errors route read failed: " + why);
    return json({ ok: false, error: "read failed: " + why }, 502);
  }
  if (!result.ok) return json({ ok: false, error: result.error || "read failed" }, 502);
  return json({ ok: true, since: since, table: result.table, count: result.rows.length, errors: result.rows });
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
const KEEPER_PAUSE_KEY = "keeper:paused";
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
  for (const name of ["KEEPER_HMAC_SECRET", "KEEPER_TOKEN", "RELAY_TOKEN", "RELAY_DEVICE_KEY", "NTFY_TOPIC"]) {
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

function logStoreFailure(env, action, error) {
  const why = redactSecrets(env, errorText(error));
  keeperLog(env, { action: action, status: "store_failed", error: why });
  return why;
}

function randomHex(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (let i = 0; i < a.length; i = i + 1) out = out + a[i].toString(16).padStart(2, "0");
  return out;
}

function keeperId(at) {
  return "k-" + Number(at).toString(36) + "-" + randomHex(4);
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
    await reportError(error, { env: env, route: "pushKeeperPhone", source: "src/index.js:491" });
    const why = error && error.message ? error.message : String(error);
    return { error: "the phone topic could not be reached: " + why };
  }
  if (!res.ok) return { error: "the phone topic answered HTTP " + res.status };
  return { pushed: "sent", status: res.status };
}

async function readKeeperPaused(store, env) {
  const raw = await store.get(KEEPER_PAUSE_KEY);
  if (raw === null || raw === undefined) return false;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "readKeeperPaused", source: "src/index.js:505" });
    const why = "keeper paused flag is damaged: " + errorText(error);
    keeperLog(env, { action: "store_damaged", key: KEEPER_PAUSE_KEY, error: why });
    throw new Error(why);
  }
  if (typeof parsed === "boolean") return parsed;
  if (parsed && typeof parsed === "object" && typeof parsed.paused === "boolean") return parsed.paused;
  const why = "keeper paused flag is damaged: expected a boolean or {paused: boolean}";
  keeperLog(env, { action: "store_damaged", key: KEEPER_PAUSE_KEY, error: why });
  throw new Error(why);
}

async function readKeeperList(store, key, env) {
  const raw = await store.get(key);
  if (raw === null || raw === undefined) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "readKeeperList", source: "src/index.js:523" });
    const why = "keeper store value damaged at " + key + ": " + errorText(error);
    keeperLog(env, { action: "store_damaged", key: key, error: why });
    throw new Error(why);
  }
  if (!Array.isArray(parsed)) {
    const why = "keeper store value damaged at " + key + ": not a list";
    keeperLog(env, { action: "store_damaged", key: key, error: why });
    throw new Error(why);
  }
  return parsed;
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
    const hitById = match.id && row && row.id === match.id;
    const hitByFields =
      row && row.time === match.time && row.event === match.event && row.key === match.key;
    if (hitById || (!match.id && hitByFields)) {
      row.status = status;
      row.attempts = attempts;
      found = true;
      break;
    }
  }
  if (!found) {
    history.unshift({
      id: match.id || keeperId(Date.now()),
      time: match.time,
      event: match.event,
      key: match.key,
      status: status,
      attempts: attempts,
    });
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
    await reportError(error, { env: env, route: "saveKeeperDelivery", source: "src/index.js:583" });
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
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:602" });
    return json({ ok: false, error: "body could not be read" }, 400);
  }

  let signatureOk = false;
  try {
    signatureOk = await keeperSignatureOk(req, env, raw);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:609" });
    const why = redactSecrets(env, errorText(error));
    keeperLog(env, { action: "keeper_signature_check", status: "error", error: why });
    return json({ ok: false, error: "signature check failed: " + why }, 503);
  }
  if (!signatureOk) return json({ ok: false, error: "bad or missing signature" }, 401);

  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:619" });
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
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:633" });
    const why = redactSecrets(env, errorText(error));
    keeperLog(env, { action: "keeper_body_hash", status: "error", error: why });
    return json({ ok: false, error: "body hash failed: " + why }, 503);
  }
  const dedupeKey = KEEPER_DEDUPE_PREFIX + dedupeId;

  let seenRaw;
  try {
    seenRaw = await store.get(dedupeKey);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:643" });
    const why = logStoreFailure(env, "keeper_dedupe_read", error);
    return json({ ok: false, error: "relay store read failed: " + why }, 503);
  }
  let seen = 0;
  if (seenRaw !== null && seenRaw !== undefined && seenRaw !== "") {
    seen = Number(seenRaw);
    if (!Number.isFinite(seen) || seen <= 0) {
      const why = "keeper dedupe mark is damaged at " + dedupeKey + ": expected a positive epoch time";
      keeperLog(env, { action: "store_damaged", key: dedupeKey, error: why });
      return json({ ok: false, error: "relay store read failed: " + why }, 503);
    }
  }
  if (seen > 0 && at - seen < KEEPER_DEDUPE_MS) {
    return json({ ok: true, deduped: true, pushed: "off", event: parsed.event, key: dedupeId, ts: at });
  }

  const hour = Math.floor(at / KEEPER_WINDOW_MS);
  const rateKey = KEEPER_RATE_PREFIX + String(hour);
  let countedRaw;
  try {
    countedRaw = await store.get(rateKey);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:665" });
    const why = logStoreFailure(env, "keeper_rate_read", error);
    return json({ ok: false, error: "relay store read failed: " + why }, 503);
  }
  let counted = 0;
  if (countedRaw !== null && countedRaw !== undefined && countedRaw !== "") {
    counted = Number(countedRaw);
    if (!Number.isFinite(counted) || counted < 0) {
      const why = "keeper rate counter is damaged at " + rateKey + ": expected a non-negative number";
      keeperLog(env, { action: "store_damaged", key: rateKey, error: why });
      return json({ ok: false, error: "relay store read failed: " + why }, 503);
    }
  }
  if (counted >= KEEPER_MAX_PER_HOUR) {
    return json(
      { ok: false, error: "rate limited: " + KEEPER_MAX_PER_HOUR + " message(s) this hour", pushed: "off" },
      429
    );
  }
  const next = counted + 1;
  const historyTime = new Date(at).toISOString();
  const historyId = keeperId(at);

  let paused = false;
  try {
    paused = await readKeeperPaused(store, env);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperWebhook", source: "src/index.js:691" });
    const why = logStoreFailure(env, "keeper_pause_read", error);
    return json({ ok: false, error: "relay store read failed: " + why }, 503);
  }
  if (paused) {
    const pendingItem = {
      id: historyId,
      event: parsed.event,
      text: parsed.text,
      key: dedupeId,
      historyId: historyId,
      historyTime: historyTime,
      status: "held",
      held: true,
      attempts: 0,
      retries: 0,
      nextAttemptAt: null,
      firstAt: at,
      lastError: "",
    };
    const historyEntry = {
      id: historyId,
      time: historyTime,
      event: parsed.event,
      key: dedupeId,
      status: "held",
      attempts: 0,
      text: parsed.text,
    };
    const storeError = await saveKeeperDelivery(env, store, {
      pendingItem: pendingItem,
      dedupeKey: dedupeKey,
      rateKey: rateKey,
      nextCount: next,
      at: at,
      historyEntry: historyEntry,
    });
    if (storeError) {
      return json(
        { ok: false, error: storeError, deduped: false, paused: true, pushed: "held", event: parsed.event, key: dedupeId, ts: at },
        503
      );
    }
    keeperLog(env, { event: parsed.event, key: dedupeId, status: "held", attempts: 0 });
    return json({
      ok: true,
      deduped: false,
      paused: true,
      held: true,
      status: "held",
      pushed: "held",
      event: parsed.event,
      key: dedupeId,
      id: historyId,
      ts: at,
    });
  }

  const push = await pushKeeperPhone(env, parsed.text, parsed.event);

  if (push.error) {
    const pendingItem = {
      id: historyId,
      event: parsed.event,
      text: parsed.text,
      key: dedupeId,
      historyId: historyId,
      historyTime: historyTime,
      attempts: 1,
      retries: 0,
      nextAttemptAt: at + KEEPER_RETRY_DELAYS_MS[0],
      firstAt: at,
      lastError: push.error,
    };
    const historyEntry = {
      id: historyId,
      time: historyTime,
      event: parsed.event,
      key: dedupeId,
      status: "pending",
      attempts: 1,
      text: parsed.text,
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
        error: storeError + " (phone push also failed: " + push.error + ")",
        deduped: false,
        pushed: "pending",
        event: parsed.event,
        key: dedupeId,
        error_push: push.error,
        ts: at,
      },
      503
    );
  }

  const status = push.pushed === "sent" ? "sent" : "off";
  const historyEntry = {
    id: historyId,
    time: historyTime,
    event: parsed.event,
    key: dedupeId,
    status: status,
    attempts: 1,
    text: parsed.text,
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
    id: historyId,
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
  let paused = false;
  try {
    paused = await readKeeperPaused(store, env);
  } catch (error) {
    await reportError(error, { env: env, route: "processKeeperPending", source: "src/index.js:872" });
    const why = logStoreFailure(env, "keeper_pause_read", error);
    throw new Error("keeper pause read failed: " + why);
  }
  if (paused) return;
  const pending = await readKeeperList(store, KEEPER_PENDING_KEY, env);
  if (!pending.length) return;

  const now = Date.now();
  const keep = [];
  let changed = false;
  for (const item of pending) {
    if (!item || typeof item.event !== "string" || typeof item.text !== "string") {
      changed = true;
      keeperLog(env, {
        event: "pending",
        status: "dropped_damaged",
        error: "pending row is not an object with event and text",
      });
      continue;
    }
    if (item.held === true || item.status === "held") {
      keep.push(item);
      continue;
    }
    const due = Number(item.nextAttemptAt);
    if (!Number.isFinite(due) || now < due) {
      keep.push(item);
      continue;
    }
    const attempts = (Number.isFinite(Number(item.attempts)) ? Number(item.attempts) : 1) + 1;
    const key = typeof item.key === "string" ? item.key : "";
    const match = { id: item.historyId, time: item.historyTime, event: item.event, key: key };
    const push = await pushKeeperPhone(env, item.text, item.event);

    if (!push.error) {
      keeperLog(env, { event: item.event, key: key, status: "sent", attempts: attempts });
      changed = true;
      try {
        await updateHistory(store, env, match, "sent", attempts);
      } catch (error) {
        await reportError(error, { env: env, route: "processKeeperPending", source: "src/index.js:912" });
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
        await reportError(error, { env: env, route: "processKeeperPending", source: "src/index.js:932" });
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
      await reportError(error, { env: env, route: "processKeeperPending", source: "src/index.js:960" });
      const why = redactSecrets(env, errorText(error));
      keeperLog(env, { event: item.event, key: key, status: "store_failed", attempts: attempts, error: why });
      throw new Error("keeper pending history update failed: " + why);
    }
  }

  if (changed) {
    try {
      await store.put(KEEPER_PENDING_KEY, JSON.stringify(keep));
    } catch (error) {
      await reportError(error, { env: env, route: "processKeeperPending", source: "src/index.js:970" });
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
    await reportError(error, { env: env, route: "keeperHistory", source: "src/index.js:984" });
    const why = logStoreFailure(env, "keeper_history_read", error);
    return json({ ok: false, error: "relay store read failed: " + why }, 503);
  }
}

async function keeperReplay(req, env) {
  if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);

  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    await reportError(error, { env: env, route: "keeperReplay", source: "src/index.js:996" });
    return json({ ok: false, error: "body could not be read" }, 400);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperReplay", source: "src/index.js:1002" });
    return json({ ok: false, error: "body must be JSON" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: "body must be a JSON object" }, 400);
  }
  const rawId =
    typeof body.id === "string"
      ? body.id.trim()
      : typeof body.historyId === "string"
        ? body.historyId.trim()
        : typeof body.history_id === "string"
          ? body.history_id.trim()
          : "";
  const rawKey = typeof body.key === "string" ? body.key.trim() : "";
  if (!rawId && !rawKey) {
    return json({ ok: false, error: "body must name a stored delivery by key or history id" }, 400);
  }

  const store = keeperStore(env);
  if (!store) return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);

  let history;
  try {
    history = await readKeeperList(store, KEEPER_HISTORY_KEY, env);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperReplay", source: "src/index.js:1027" });
    const why = logStoreFailure(env, "keeper_replay_read", error);
    return json({ ok: false, error: "relay store read failed: " + why }, 503);
  }

  let source = null;
  if (rawId) {
    source = history.find((row) => row && typeof row.id === "string" && row.id === rawId) || null;
  } else {
    source = history.find((row) => row && row.key === rawKey) || null;
  }
  if (!source) {
    return json(
      { ok: false, error: rawId ? "no stored delivery for history id" : "no stored delivery for key" },
      404
    );
  }
  if (typeof source.text !== "string" || source.text.length === 0) {
    return json({ ok: false, error: "stored delivery has no text to replay" }, 404);
  }

  const at = Date.now();
  const replayId = keeperId(at);
  const historyTime = new Date(at).toISOString();
  const key = source.key;
  const event = source.event;
  const text = source.text;
  const push = await pushKeeperPhone(env, text, event);

  if (push.error) {
    const pendingItem = {
      id: replayId,
      event: event,
      text: text,
      key: key,
      historyId: replayId,
      historyTime: historyTime,
      attempts: 1,
      retries: 0,
      nextAttemptAt: at + KEEPER_RETRY_DELAYS_MS[0],
      firstAt: at,
      lastError: push.error,
      replayed: true,
    };
    const historyEntry = {
      id: replayId,
      time: historyTime,
      event: event,
      key: key,
      originalKey: key,
      status: "pending",
      attempts: 1,
      text: text,
      replayed: true,
    };
    try {
      const pending = await readKeeperList(store, KEEPER_PENDING_KEY, env);
      pending.push(pendingItem);
      await store.put(KEEPER_PENDING_KEY, JSON.stringify(pending));
      await addHistory(store, env, historyEntry);
    } catch (error) {
      await reportError(error, { env: env, route: "keeperReplay", source: "src/index.js:1087" });
      const why = logStoreFailure(env, "keeper_replay_write", error);
      return json({ ok: false, error: "relay store write failed: " + why }, 503);
    }
    keeperLog(env, {
      event: event,
      key: key,
      status: "pending",
      attempts: 1,
      replayed: true,
      error: push.error,
    });
    return json(
      {
        ok: false,
        replayed: true,
        id: replayId,
        event: event,
        key: key,
        originalKey: key,
        pushed: "pending",
        queued: true,
        error: push.error,
        ts: at,
      },
      503
    );
  }

  const status = push.pushed === "sent" ? "sent" : "off";
  const historyEntry = {
    id: replayId,
    time: historyTime,
    event: event,
    key: key,
    originalKey: key,
    status: status,
    attempts: 1,
    text: text,
    replayed: true,
  };
  try {
    await addHistory(store, env, historyEntry);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperReplay", source: "src/index.js:1130" });
    const why = logStoreFailure(env, "keeper_replay_write", error);
    return json({ ok: false, error: "relay store write failed: " + why }, 503);
  }
  keeperLog(env, {
    event: event,
    key: key,
    status: status,
    attempts: 1,
    replayed: true,
  });
  return json({
    ok: true,
    replayed: true,
    id: replayId,
    event: event,
    key: key,
    originalKey: key,
    pushed: push.pushed,
    status: status,
    ts: at,
  });
}

async function keeperPause(req, env) {
  if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);

  let raw;
  try {
    raw = await req.text();
  } catch (error) {
    await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1160" });
    return json({ ok: false, error: "body could not be read" }, 400);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1166" });
    return json({ ok: false, error: "body must be JSON" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.paused !== "boolean") {
    return json(
      { ok: false, error: "body must be JSON like {\"paused\": true} or {\"paused\": false}" },
      400
    );
  }

  const wantPaused = body.paused;
  const store = keeperStore(env);
  if (!store) return json({ ok: false, error: "the RELAY KV binding is missing" }, 503);
  const at = Date.now();

  if (wantPaused) {
    try {
      await store.put(KEEPER_PAUSE_KEY, JSON.stringify({ paused: true, ts: at }));
    } catch (error) {
      await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1184" });
      const why = logStoreFailure(env, "keeper_pause_write", error);
      return json({ ok: false, error: "relay store write failed: " + why }, 503);
    }
    keeperLog(env, { event: "pause", status: "paused", ts: at });
    return json({ ok: true, paused: true, ts: at });
  }

  let pending;
  try {
    pending = await readKeeperList(store, KEEPER_PENDING_KEY, env);
  } catch (error) {
    await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1195" });
    const why = logStoreFailure(env, "keeper_resume_read", error);
    return json({ ok: false, paused: true, error: "relay store read failed: " + why }, 503);
  }
  try {
    await store.put(KEEPER_PAUSE_KEY, JSON.stringify({ paused: false, ts: at }));
  } catch (error) {
    await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1201" });
    const why = logStoreFailure(env, "keeper_resume_write", error);
    return json({ ok: false, paused: true, error: "relay store write failed: " + why }, 503);
  }

  const keep = [];
  let resumed = 0;
  let failed = 0;
  let damaged = 0;
  for (const item of pending) {
    if (!item || !(item.held === true || item.status === "held")) {
      keep.push(item);
      continue;
    }
    if (typeof item.event !== "string" || typeof item.text !== "string") {
      damaged += 1;
      keeperLog(env, { event: "pause", status: "resume_damaged", key: typeof item.key === "string" ? item.key : "" });
      keep.push(item);
      continue;
    }
    const attempts = (Number.isFinite(Number(item.attempts)) ? Number(item.attempts) : 0) + 1;
    const key = typeof item.key === "string" ? item.key : "";
    const push = await pushKeeperPhone(env, item.text, item.event);
    if (push.error) {
      failed += 1;
      const nextItem = Object.assign({}, item, {
        attempts: attempts,
        lastAttemptAt: at,
        lastError: push.error,
      });
      keep.push(nextItem);
      keeperLog(env, {
        event: item.event,
        key: key,
        status: "resume_failed",
        attempts: attempts,
        error: push.error,
      });
      continue;
    }
    resumed += 1;
    const historyEntry = {
      id: keeperId(at),
      time: new Date(at).toISOString(),
      event: item.event,
      key: key,
      status: "resumed",
      attempts: attempts,
      text: item.text,
      resumed: true,
      originalId: item.historyId || null,
    };
    try {
      await addHistory(store, env, historyEntry);
    } catch (error) {
      await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1255" });
      const why = logStoreFailure(env, "keeper_resume_write", error);
      return json({ ok: false, paused: false, resumed: resumed, failed: failed, error: "relay store write failed: " + why }, 503);
    }
    keeperLog(env, { event: item.event, key: key, status: "resumed", attempts: attempts });
  }

  try {
    await store.put(KEEPER_PENDING_KEY, JSON.stringify(keep));
  } catch (error) {
    await reportError(error, { env: env, route: "keeperPause", source: "src/index.js:1264" });
    const why = logStoreFailure(env, "keeper_resume_write", error);
    return json({ ok: false, paused: false, resumed: resumed, failed: failed, error: "relay store write failed: " + why }, 503);
  }
  if (failed > 0 || damaged > 0) {
    const why =
      failed > 0 && damaged > 0
        ? "one or more held pushes failed and one or more held items are damaged; kept in pending"
        : failed > 0
          ? "one or more held pushes failed; kept in pending"
          : "one or more held items are damaged; kept in pending";
    return json(
      {
        ok: false,
        paused: false,
        resumed: resumed,
        failed: failed,
        damaged: damaged,
        error: why,
        ts: at,
      },
      503
    );
  }
  return json({ ok: true, paused: false, resumed: resumed, failed: 0, damaged: 0, ts: at });
}

async function loadCore() {
  try {
    return (await import("./core.js")).default;
  } catch (error) {
    await reportError(error, { route: "loadCore", source: "src/index.js:1294" });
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
    if (path === "/errors") {
      if (req.method === "GET") {
        try {
          return await errorsRoute(req, env);
        } catch (error) {
          await reportError(error, { env: env, route: "/errors", source: "src/index.js:1329" });
          const why = redactSecrets(env, error && error.message ? error.message : String(error));
          console.log("errors route failed: " + why);
          return json({ ok: false, error: "errors read failed: " + why }, 502);
        }
      }
      if (req.method === "POST") {
        try {
          return await errorsWriteRoute(req, env);
        } catch (error) {
          await reportError(error, { env: env, route: "/errors", source: "src/index.js:1338" });
          const why = redactSecrets(env, error && error.message ? error.message : String(error));
          console.log("errors write route failed: " + why);
          return json({ ok: false, error: "errors write failed: " + why }, 502);
        }
      }
      return json({ ok: false, error: "method not allowed" }, 405);
    }
    if (path === "/keeper/history") {
      if (req.method === "GET") {
        if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
        return keeperHistory(env);
      }
      return json({ ok: false, error: "method not allowed" }, 405);
    }
    if (path === "/keeper/replay") {
      if (req.method === "POST") {
        try {
          return await keeperReplay(req, env);
        } catch (error) {
          await reportError(error, { env: env, route: "/keeper/replay", source: "src/index.js:1357" });
          const why = redactSecrets(env, errorText(error));
          keeperLog(env, { event: "keeper_replay", status: "error", error: why });
          return json({ ok: false, error: "keeper replay failed: " + why }, 503);
        }
      }
      return json({ ok: false, error: "method not allowed" }, 405);
    }
    if (path === "/keeper/pause") {
      if (req.method === "POST") {
        try {
          return await keeperPause(req, env);
        } catch (error) {
          await reportError(error, { env: env, route: "/keeper/pause", source: "src/index.js:1369" });
          const why = redactSecrets(env, errorText(error));
          keeperLog(env, { event: "keeper_pause", status: "error", error: why });
          return json({ ok: false, error: "keeper pause failed: " + why }, 503);
        }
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
          await reportError(error, { env: env, route: "/keeper", source: "src/index.js:1385" });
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
      await reportError(error, { env: env, route: "scheduled", source: "src/index.js:1401" });
      coreError = error;
      console.log("core cron failed: " + redactSecrets(env, errorText(error)));
    }
    if (cron === "*/5 * * * *") {
      try {
        await processKeeperPending(env);
      } catch (error) {
        await reportError(error, { env: env, route: "scheduled", source: "src/index.js:1408" });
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
