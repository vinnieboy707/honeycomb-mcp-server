#!/bin/sh
# PURPOSE: Prove-all-routes.sh - prove every relay route locally before any deploy.
# prove-all-routes.sh - prove every relay route locally before any deploy.
#
# Starts the real Worker with `wrangler dev --local` and dummy bindings, starts
# a local fake Supabase over HTTPS with a throwaway CA (dummy values only),
# reads the route list from src/index.js and the src/core.js module it calls,
# then checks every route the Worker serves.
#
#   sh relay-worker/scripts/prove-all-routes.sh
#
# Exit 0 = every existing route was checked and passed.
# Exit 1 = a route failed, a route was NOT COVERED, or the local setup failed.
# No deploy, no real secret, no live Supabase write.

set -u

HERE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$HERE" || exit 1

for tool in node npx curl openssl; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    printf 'FAIL setup: %s is not installed; cannot run the local all-route proof\n' "$tool"
    exit 1
  fi
done

TMP=$(mktemp -d) || exit 1
WORKER_PID=""
FAKE_PID=""

cleanup() {
  if [ -n "$WORKER_PID" ]; then
    kill -TERM "-$WORKER_PID" 2>/dev/null || kill -TERM "$WORKER_PID" 2>/dev/null || true
    sleep 0.3
    kill -KILL "-$WORKER_PID" 2>/dev/null || kill -KILL "$WORKER_PID" 2>/dev/null || true
  fi
  if [ -n "$FAKE_PID" ]; then
    kill -TERM "$FAKE_PID" 2>/dev/null || true
    wait "$FAKE_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT HUP INT TERM

# Dummy strings only. None of these is a real token, key or address.
TOKEN="dummy-relay-token-m294"
WRONG_TOKEN="dummy-wrong-token-m294"
KEEPER_TOKEN="dummy-keeper-token-m294"
SERVICE_KEY="dummy-service-key-m294"
PORT=$((20000 + ($$ % 20000)))
FAKE_PORT=$((PORT + 1))
BASE="http://127.0.0.1:$PORT"

# 1. Read the route list from the Worker source.
cat > "$TMP/routes.cjs" <<'NODE'
const fs = require("node:fs");
const index = fs.readFileSync("src/index.js", "utf8");
const core = fs.readFileSync("src/core.js", "utf8");
const routes = new Set();
for (const m of index.matchAll(/if \(path === "([^"]+)"\) \{([\s\S]*?)\n {4}\}/g)) {
  for (const mm of m[2].matchAll(/if \(req\.method === "([A-Z]+)"\)/g)) routes.add(mm[1] + " " + m[1]);
}
for (const m of core.matchAll(/if \(path === "([^"]+)"(?: && req\.method === "([A-Z]+)")?\)/g)) {
  routes.add((m[2] || "GET") + " " + m[1]);
}
process.stdout.write([...routes].sort().join("\n") + "\n");
NODE
ROUTES=$(node "$TMP/routes.cjs") || {
  printf 'FAIL setup: could not read the route list from src/index.js and src/core.js\n'
  exit 1
}
TOTAL=$(printf '%s\n' "$ROUTES" | grep -c '[^[:space:]]')
if [ "$TOTAL" = "0" ]; then
  printf 'FAIL setup: no routes found by reading src/index.js and src/core.js\n'
  exit 1
fi
printf 'route source: src/index.js and src/core.js (the module its fetch calls)\n'
printf 'routes found: %s\n\n' "$TOTAL"

# 2. Throwaway CA and leaf certificate so the local Worker can trust the fake
#    Supabase over HTTPS. Dummy values only; everything lives in a temp dir.
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$TMP/ca-key.pem" -out "$TMP/ca.pem" -days 1 \
  -subj "/CN=relay-m294-fake-ca" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1 || {
  printf 'FAIL setup: openssl could not create the dummy CA certificate\n'
  exit 1
}
openssl req -newkey rsa:2048 -nodes -keyout "$TMP/leaf-key.pem" -out "$TMP/leaf.csr" \
  -subj "/CN=127.0.0.1" >/dev/null 2>&1 || {
  printf 'FAIL setup: openssl could not create the dummy server key\n'
  exit 1
}
printf 'subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' > "$TMP/ext.cnf"
openssl x509 -req -in "$TMP/leaf.csr" -CA "$TMP/ca.pem" -CAkey "$TMP/ca-key.pem" -CAcreateserial \
  -out "$TMP/leaf.pem" -days 1 -extfile "$TMP/ext.cnf" >/dev/null 2>&1 || {
  printf 'FAIL setup: openssl could not sign the dummy server certificate\n'
  exit 1
}

# 3. Fake Supabase. Answers 201 with row id 4242 for a good row, and 500 with
#    the reason "fake supabase down" when the row subject says fake-supabase-500.
cat > "$TMP/fake-supabase.cjs" <<'NODE'
const https = require("node:https");
const fs = require("node:fs");
const server = https.createServer(
  { key: fs.readFileSync(process.env.FAKE_KEY), cert: fs.readFileSync(process.env.FAKE_CERT) },
  (req, res) => {
    if (req.method === "GET" && req.url === "/ready") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ready");
      return;
    }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      if (body.includes("fake-supabase-500")) {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end("fake supabase down");
        return;
      }
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify([{ id: 4242 }]));
    });
  }
);
server.listen(Number(process.env.FAKE_PORT), "127.0.0.1");
NODE
FAKE_KEY="$TMP/leaf-key.pem" FAKE_CERT="$TMP/leaf.pem" FAKE_PORT="$FAKE_PORT" node "$TMP/fake-supabase.cjs" > "$TMP/fake.log" 2>&1 &
FAKE_PID=$!
fake_ready=0
for _ in $(seq 1 20); do
  if [ "$(curl -sS --cacert "$TMP/ca.pem" -o /dev/null -w '%{http_code}' "https://127.0.0.1:$FAKE_PORT/ready" 2>/dev/null || true)" = "200" ]; then
    fake_ready=1
    break
  fi
  sleep 0.5
done
if [ "$fake_ready" != "1" ]; then
  printf 'FAIL setup: the local fake Supabase did not start\n'
  tail -5 "$TMP/fake.log" 2>/dev/null || true
  exit 1
fi

# 4. Start the real Worker locally with wrangler dev and dummy bindings.
export SSL_CERT_FILE="$TMP/ca.pem"
setsid npx --yes wrangler@4 dev --local --ip 127.0.0.1 --port "$PORT" \
  --var "RELAY_TOKEN:$TOKEN" \
  --var "KEEPER_TOKEN:$KEEPER_TOKEN" \
  --var "SUPABASE_URL:https://127.0.0.1:$FAKE_PORT" \
  --var "SUPABASE_SERVICE_ROLE_KEY:$SERVICE_KEY" \
  --persist-to "$TMP/wrangler-state" \
  --show-interactive-dev-session=false --log-level=warn > "$TMP/wrangler.log" 2>&1 &
WORKER_PID=$!

worker_ready=0
for _ in $(seq 1 60); do
  if [ "$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/health" 2>/dev/null || true)" = "200" ]; then
    worker_ready=1
    break
  fi
  if ! kill -0 "$WORKER_PID" 2>/dev/null; then
    break
  fi
  sleep 1
done
if [ "$worker_ready" != "1" ]; then
  printf 'FAIL setup: wrangler dev could not run the local Worker\n'
  tail -20 "$TMP/wrangler.log" 2>/dev/null || true
  exit 1
fi
printf 'local Worker: wrangler dev at %s with dummy bindings\n\n' "$BASE"

# 5. Probe helpers.
BODY="$TMP/body.txt"
: > "$TMP/covered.txt"
FAILS=0
CHECKED=0

req() {
  method=$1
  path=$2
  token=$3
  data=${4:-}
  if [ -n "$data" ]; then
    if [ -n "$token" ]; then
      code=$(curl -sS -o "$BODY" -w '%{http_code}' -X "$method" \
        -H "authorization: Bearer $token" -H "content-type: application/json" \
        -d "$data" "$BASE$path" 2>/dev/null) || code="000"
    else
      code=$(curl -sS -o "$BODY" -w '%{http_code}' -X "$method" \
        -H "content-type: application/json" -d "$data" "$BASE$path" 2>/dev/null) || code="000"
    fi
  else
    if [ -n "$token" ]; then
      code=$(curl -sS -o "$BODY" -w '%{http_code}' -X "$method" \
        -H "authorization: Bearer $token" "$BASE$path" 2>/dev/null) || code="000"
    else
      code=$(curl -sS -o "$BODY" -w '%{http_code}' -X "$method" "$BASE$path" 2>/dev/null) || code="000"
    fi
  fi
  [ -n "$code" ] || code="000"
}

body_has() {
  grep -Fq -- "$1" "$BODY" 2>/dev/null
}

ok() {
  printf 'ok   %s\n' "$1"
  CHECKED=$((CHECKED + 1))
}

bad() {
  printf 'FAIL %s\n' "$1"
  FAILS=$((FAILS + 1))
  CHECKED=$((CHECKED + 1))
}

cover() {
  printf '%s\n' "$1" >> "$TMP/covered.txt"
}

# 6. GET /health.
req GET /health "" ""
if [ "$code" = "200" ] && body_has '"ok":true'; then
  ok "GET /health -> 200 ok"
else
  bad "GET /health: expected 200 {ok:true}, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi
cover "GET /health"

# 7. GET /errors with no token and with a wrong token.
req GET "/errors?since=2026-12-22T00:00:00Z" "" ""
if [ "$code" = "401" ] && body_has 'bad or missing token'; then
  ok "GET /errors no token -> 401 bad or missing token"
else
  bad "GET /errors (no token): expected 401 bad or missing token, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi
req GET "/errors?since=2026-12-22T00:00:00Z" "$WRONG_TOKEN" ""
if [ "$code" = "401" ] && body_has 'bad or missing token'; then
  ok "GET /errors wrong token -> 401 bad or missing token"
else
  bad "GET /errors (wrong token): expected 401 bad or missing token, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi
cover "GET /errors"

# 8. POST /errors: good row -> 201 with the row id from fake Supabase.
GOOD='{"project":"honeycomb-relay","kind":"relay_error","severity":"error","subject":"prove all routes","detail":{"stage":"m294"},"source":"prove-all-routes"}'
req POST /errors "$TOKEN" "$GOOD"
if [ "$code" = "201" ] && body_has '"id":4242'; then
  ok "POST /errors good body -> 201 with row id 4242"
else
  bad "POST /errors (good body): expected 201 with id 4242, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi

# 9. POST /errors missing detail -> 400 naming detail.
MISSING='{"project":"honeycomb-relay","kind":"relay_error","severity":"error","subject":"prove missing field","source":"prove-all-routes"}'
req POST /errors "$TOKEN" "$MISSING"
if [ "$code" = "400" ] && body_has 'detail'; then
  ok "POST /errors missing detail -> 400 naming detail"
else
  bad "POST /errors (missing detail): expected 400 naming detail, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi

# 10. POST /errors when the fake Supabase answers 500 -> 502 with the reason.
SUPABASE500='{"project":"honeycomb-relay","kind":"relay_error","severity":"error","subject":"fake-supabase-500","detail":{"stage":"m294"},"source":"prove-all-routes"}'
req POST /errors "$TOKEN" "$SUPABASE500"
if [ "$code" = "502" ] && body_has 'http 500' && body_has 'fake supabase down'; then
  ok "POST /errors fake Supabase 500 -> 502 with the reason"
else
  bad "POST /errors (fake Supabase 500): expected 502 with the reason, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
fi
cover "POST /errors"

# 11. Every other route the Worker serves must refuse a tokenless call with 401.
while IFS= read -r route; do
  [ -z "$route" ] && continue
  case "$route" in
    "GET /health"|"GET /errors"|"POST /errors") continue ;;
  esac
  method=${route%% *}
  path=${route#* }
  req "$method" "$path" "" ""
  if [ "$code" = "401" ] && body_has 'bad or missing token'; then
    ok "$route no token -> 401 bad or missing token"
  else
    bad "$route (no token): expected 401 bad or missing token, got HTTP $code $(head -c 200 "$BODY" 2>/dev/null)"
  fi
  cover "$route"
done <<EOF
$ROUTES
EOF

# 12. Coverage summary: every route must have been checked.
printf '\n'
NOT_COVERED=0
while IFS= read -r route; do
  [ -z "$route" ] && continue
  if ! grep -Fxq -- "$route" "$TMP/covered.txt"; then
    printf 'NOT COVERED %s\n' "$route"
    NOT_COVERED=$((NOT_COVERED + 1))
  fi
done <<EOF
$ROUTES
EOF

PRESENT=$(printf '%s\n' "$ROUTES" | grep -c '[^[:space:]]')
COVERED=$(grep -c '[^[:space:]]' "$TMP/covered.txt" 2>/dev/null || true)
[ -n "$COVERED" ] || COVERED=0
printf 'routes checked: %s of %s that exist\n' "$COVERED" "$PRESENT"
printf 'route probes run: %s\n' "$CHECKED"

if [ "$NOT_COVERED" != "0" ]; then
  printf 'FAIL prove-all-routes: %s route(s) NOT COVERED\n' "$NOT_COVERED"
  exit 1
fi
if [ "$COVERED" != "$PRESENT" ]; then
  printf 'FAIL prove-all-routes: checked %s route(s) of %s that exist\n' "$COVERED" "$PRESENT"
  exit 1
fi
if [ "$FAILS" != "0" ]; then
  printf 'prove-all-routes failed: %s of %s route(s) failed\n' "$FAILS" "$PRESENT"
  exit 1
fi
printf '\nprove-all-routes clear: checked %s of %s routes, all passed against the local Worker.\n' "$COVERED" "$PRESENT"
exit 0
