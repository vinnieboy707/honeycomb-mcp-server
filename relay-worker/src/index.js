// Honeycomb relay: a small message mailbox on Cloudflare Workers.
// Two readers (Chenzo on the phone page, buffy from the cloud) share one KV namespace.
// It also has two Workers AI helpers (/ai, /embed) and a daily read-only keeper check.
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

// The daily check reads Base through a public RPC. Read only.
const RPC_URL = "https://base-rpc.publicnode.com";
const KEEPER_LOGS = "0xb157626af1afc4438222895540fad665d97c807d";
const KEEPER_OPERATOR = "0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f";
const KEEPER_OWNER = "0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a";
const KEEPER_DEPTH = 3000;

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
    /* a body that is not JSON is a bad request, handled by the caller */
  }
  return null;
}

async function addNote(env, from, text) {
  if (typeof text !== "string") return { error: "text must be a string" };
  const body = text.trim();
  if (body.length === 0) return { error: "text is empty" };
  if (from !== "chenzo" && from !== "buffy") return { error: 'from must be "chenzo" or "buffy"' };
  const ts = Date.now();
  const id = pad(ts, 13) + "-" + randomHex(3);
  const rec = { id: id, from: from, text: body.slice(0, MAX_TEXT), ts: ts };
  await env.RELAY.put(PREFIX + id, JSON.stringify(rec));
  return { ok: true, id: rec.id, from: rec.from, text: rec.text, ts: rec.ts };
}

async function allNotes(env) {
  const out = [];
  let cursor;
  for (let page = 0; page < 200; page = page + 1) {
    const opts = { prefix: PREFIX };
    if (cursor) opts.cursor = cursor;
    const res = await env.RELAY.list(opts);
    const keys = res.keys || [];
    for (let i = 0; i < keys.length; i = i + 1) {
      const raw = await env.RELAY.get(keys[i].name);
      if (raw) {
        try {
          out.push(JSON.parse(raw));
        } catch (e) {
          /* skip a damaged record */
        }
      }
    }
    if (res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  out.sort(function (a, b) {
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
  return out;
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

async function rpc(method, params) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params || [] }),
  });
  if (!res.ok) throw new Error(method + " -> HTTP " + res.status);
  const data = await res.json();
  if (!data || data.error) throw new Error(method + " -> " + ((data && data.error && data.error.message) || "RPC error"));
  return data.result;
}

// Wei (hex) to ETH with 6 decimals, as a string. No rounding, just a cut.
function eth(weiHex) {
  const wei = BigInt(weiHex);
  const unit = BigInt("1000000000000000000");
  const whole = wei / unit;
  const frac = (wei % unit) / BigInt("1000000000000");
  return whole.toString() + "." + frac.toString().padStart(6, "0");
}

async function keeperCheck(env) {
  let step = "eth_blockNumber";
  let block = 0;
  let text;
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
    const count = Array.isArray(logs) ? logs.length : 0;
    step = "eth_getBalance";
    const operatorWei = await rpc("eth_getBalance", [KEEPER_OPERATOR, "latest"]);
    const ownerWei = await rpc("eth_getBalance", [KEEPER_OWNER, "latest"]);
    step = "eth_getTransactionCount";
    const nonce = Number(BigInt(await rpc("eth_getTransactionCount", [KEEPER_OPERATOR, "latest"])));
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
      " ETH";
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    text = "keeper check failed at " + step + (block ? " (block " + block + ")" : "") + ": " + why;
  }
  try {
    const saved = await addNote(env, "buffy", text);
    if (saved.error) console.log("keeper note not saved: " + saved.error);
  } catch (error) {
    console.log("keeper note not saved: " + (error && error.message ? error.message : error));
  }
  return text;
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
var API = { note: "/note", reply: "/reply", notes: "/notes", latest: "/latest", ai: "/ai" };
var log = document.getElementById("log");
var err = document.getElementById("err");
var txt = document.getElementById("txt");
var ask = document.getElementById("ask");
var ans = document.getElementById("ans");
function show(m){
  var d = document.createElement("div");
  d.className = "m " + (m.from === "buffy" ? "bu" : "me");
  var w = document.createElement("span");
  w.className = "who";
  w.textContent = m.from + "  " + new Date(m.ts).toLocaleTimeString();
  var b = document.createElement("span");
  b.textContent = m.text;
  d.appendChild(w); d.appendChild(b); log.appendChild(d);
}
function load(){
  fetch(API.latest + "?token=" + encodeURIComponent(TOKEN)).then(function(r){ return r.json(); }).then(function(j){
    log.innerHTML = "";
    (j.messages || j.notes || []).forEach(show);
    err.textContent = "";
    window.scrollTo(0, document.body.scrollHeight);
  }).catch(function(){
    err.textContent = "Could not load. Check the token in the link.";
  });
}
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

export default {
  async fetch(req, env) {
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
      const r = await addNote(env, body.from, body.text);
      if (r.error) return json(r, 400);
      return json(r);
    }

    if (path === "/reply" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const r = await addNote(env, "buffy", body.text);
      if (r.error) return json(r, 400);
      return json(r);
    }

    if (path === "/notes" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const sinceRaw = url.searchParams.get("since");
      const since = sinceRaw === null || sinceRaw === "" ? 0 : Number(sinceRaw);
      if (!Number.isFinite(since) || since < 0) return json({ ok: false, error: "since must be a number" }, 400);
      const all = await allNotes(env);
      const list = all.filter(function (m) { return m.ts > since; });
      return json({
        ok: true,
        messages: list,
        notes: list, // same list under the name older clients read
        next: list.length ? list[list.length - 1].ts : since,
      });
    }

    if (path === "/latest" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const all = await allNotes(env);
      const list = all.slice(Math.max(0, all.length - MAX_LIST));
      return json({ ok: true, messages: list, notes: list });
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
        const vectors = out && Array.isArray(out.data) ? out.data : [];
        if (vectors.length === 0) throw new Error("no vectors came back");
        return json({ ok: true, model: EMBED_MODEL, width: vectors[0].length, count: vectors.length, vectors: vectors });
      } catch (error) {
        const why = hideToken(error && error.message ? error.message : error, env.RELAY_TOKEN);
        return json({ ok: false, error: "embedding call failed: " + why }, 502);
      }
    }

    const known = ["/", "/note", "/reply", "/notes", "/latest", "/health", "/ai", "/ai/models", "/embed"];
    if (known.indexOf(path) >= 0) return json({ ok: false, error: "method not allowed" }, 405);
    return json({ ok: false, error: "not found" }, 404);
  },

  // 15:17 UTC every day. Read only: block, logs, two balances and one nonce.
  async scheduled(event, env, ctx) {
    const work = keeperCheck(env);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
    await work;
  },
};
