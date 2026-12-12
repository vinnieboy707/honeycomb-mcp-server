// Honeycomb relay: a small message mailbox on Cloudflare Workers.
// Two readers (Chenzo on the phone page, buffy from the cloud) share one KV namespace.
// It never calls a model and never reaches vdizzle.

const PREFIX = "msg:";
const MAX_TEXT = 4000;
const MAX_LIST = 50;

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

async function addNote(env, from, text) {
  if (typeof text !== "string") return { error: "text must be a string" };
  const body = text.trim();
  if (body.length === 0) return { error: "text is empty" };
  if (from !== "chenzo" && from !== "buffy") return { error: 'from must be "chenzo" or "buffy"' };
  const ts = Date.now();
  const id = pad(ts, 13) + "-" + randomHex(3);
  const rec = { id: id, from: from, text: body.slice(0, MAX_TEXT), ts: ts };
  await env.RELAY.put(PREFIX + id, JSON.stringify(rec));
  return { ok: true, id: rec.id, ts: rec.ts };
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

function page(token) {
  const t = String(token || "").replace(/[&<>"']/g, function (c) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Honeycomb relay</title>
<style>
body{font:16px/1.45 system-ui,sans-serif;margin:0;padding:14px;background:#111;color:#eee}
h1{font-size:18px;margin:0 0 12px}
#log{display:flex;flex-direction:column;gap:8px;margin-bottom:14px}
.m{padding:9px 11px;border-radius:10px;max-width:92%;white-space:pre-wrap;word-wrap:break-word}
.me{background:#1f4d3a;align-self:flex-end}
.bu{background:#233347;align-self:flex-start}
.who{font-size:11px;opacity:.6;display:block;margin-bottom:3px}
textarea{width:100%;box-sizing:border-box;min-height:76px;padding:10px;border-radius:10px;border:1px solid #444;background:#1a1a1a;color:#eee;font:inherit}
button{margin-top:8px;width:100%;padding:12px;border:0;border-radius:10px;background:#2f7d5b;color:#fff;font:inherit}
#err{color:#ff9b9b;min-height:20px;font-size:13px;margin-top:8px}
</style></head><body>
<h1>Honeycomb relay</h1>
<div id="log"></div>
<textarea id="txt" placeholder="Write a note"></textarea>
<button id="send">Send</button>
<div id="err"></div>
<script>
var TOKEN = ${JSON.stringify(t)};
var log = document.getElementById("log");
var err = document.getElementById("err");
var txt = document.getElementById("txt");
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
  fetch("/latest?token=" + encodeURIComponent(TOKEN)).then(function(r){ return r.json(); }).then(function(j){
    log.innerHTML = "";
    (j.messages || []).forEach(show);
    err.textContent = "";
    window.scrollTo(0, document.body.scrollHeight);
  }).catch(function(){ err.textContent = "Could not load. Check the token in the link."; });
}
document.getElementById("send").addEventListener("click", function(){
  var t = txt.value.trim();
  if (!t) { err.textContent = "Type something first."; return; }
  fetch("/note", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + TOKEN }, body: JSON.stringify({ from: "chenzo", text: t }) })
    .then(function(r){ if (!r.ok) throw new Error("status " + r.status); return r.json(); })
    .then(function(){ txt.value = ""; load(); })
    .catch(function(e){ err.textContent = "Send failed: " + e.message; });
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
      if (await tokenOk(req, env, true) !== true) return json({ error: "bad or missing token" }, 401);
      return new Response(page(url.searchParams.get("token")), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (path === "/note" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ error: "bad or missing token" }, 401);
      let body;
      try { body = await req.json(); } catch (e) { return json({ error: "body must be JSON" }, 400); }
      const r = await addNote(env, body && body.from, body && body.text);
      if (r.error) return json(r, 400);
      return json(r);
    }

    if (path === "/reply" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ error: "bad or missing token" }, 401);
      let body;
      try { body = await req.json(); } catch (e) { return json({ error: "body must be JSON" }, 400); }
      const r = await addNote(env, "buffy", body && body.text);
      if (r.error) return json(r, 400);
      return json(r);
    }

    if (path === "/notes" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ error: "bad or missing token" }, 401);
      const sinceRaw = url.searchParams.get("since");
      const since = sinceRaw === null || sinceRaw === "" ? 0 : Number(sinceRaw);
      if (!Number.isFinite(since)) return json({ error: "since must be a number" }, 400);
      const all = await allNotes(env);
      return json({ messages: all.filter(function (m) { return m.ts > since; }) });
    }

    if (path === "/latest" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ error: "bad or missing token" }, 401);
      const all = await allNotes(env);
      return json({ messages: all.slice(Math.max(0, all.length - MAX_LIST)) });
    }

    const known = ["/", "/note", "/reply", "/notes", "/latest", "/health"];
    if (known.indexOf(path) >= 0) return json({ error: "method not allowed" }, 405);
    return json({ error: "not found" }, 404);
  },
};
