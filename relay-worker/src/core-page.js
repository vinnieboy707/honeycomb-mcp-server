// PURPOSE: The phone page HTML and its inline script, served at GET /.
// The phone page HTML and its inline script, served at GET /.

export function page(token) {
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
function reportClientError(e, where){
  var why = e && e.message ? e.message : String(e);
  var row = { project: "honeycomb-relay", kind: "relay_error", severity: "error", subject: (where + ": " + why).slice(0, 500), detail: { route: where, source: "src/core-page.js", message: why }, source: "src/core-page.js" };
  fetch("/errors", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + TOKEN }, body: JSON.stringify(row) })
    .then(function(r){ if (r.status !== 201) console.error("reportError: POST /errors failed: HTTP " + r.status + " (route " + where + ", source src/core-page.js)"); })
    .catch(function(err){ console.error("reportError: POST /errors failed: " + (err && err.message ? err.message : String(err)) + " (route " + where + ", source src/core-page.js)"); });
}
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
  }).catch(function(e){
    reportClientError(e, "/latest");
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
    .catch(function(e){ reportClientError(e, "/note"); err.textContent = "Send failed: " + e.message; });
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
    .catch(function(e){ reportClientError(e, "/ai"); ans.textContent = "Cannot reach the relay. Check your connection."; });
});
load();
setInterval(load, 15000);
</script></body></html>`;
}
