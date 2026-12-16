"""One-time patch: add the KEEPER_TOKEN check and GET /keeper route to src/index.js."""
from pathlib import Path

p = Path("relay-worker/src/index.js")
s = p.read_text()
if "function keeperTokenOk" in s or 'path === "/keeper"' in s:
    print("already patched")
    raise SystemExit(0)

anchor = "function pad(n, w) {"
helper = '''function keeperTokenOk(req, env) {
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

'''
assert anchor in s
s = s.replace(anchor, helper + anchor, 1)

nl = chr(10)
anchor2 = '    if (path === "/health") return json({ ok: true });' + nl
route = '''
    // The keeper check. Needs the KEEPER_TOKEN header or a matching bearer token.
    if (path === "/keeper" && req.method === "GET") {
      if (!keeperTokenOk(req, env)) return json({ ok: false, error: "bad or missing token" }, 401);
      return json({ ok: true });
    }
'''
assert anchor2 in s
s = s.replace(anchor2, anchor2 + route, 1)

old_known = '"/health", "/ai", "/ai/models", "/embed"];'
new_known = '"/health", "/keeper", "/ai", "/ai/models", "/embed"];'
assert old_known in s
s = s.replace(old_known, new_known, 1)
p.write_text(s)
print("patched")
