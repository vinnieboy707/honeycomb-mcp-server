#!/bin/sh
# PURPOSE: Write-test.sh - one write to the Chronos table through the relay-agent function.
# write-test.sh - one write to the Chronos table through the relay-agent function.
# It proves the Supabase write path end to end: an approved device signs the
# request, the function checks the signature, the allowlist and the table.
#
# It holds no secret. It reads the device key that `chronos device` uses
# (~/.chronos/device.key, mode 600), or CHRONOS_DEVICE_KEY if set. The device
# must be approved in the portal; there is no shared token.
#
#   sh scripts/write-test.sh
#
# Exit codes: 0 ok, 2 no usable device key, 3 no curl or node, 4 signature or
# device refused, 5 Postgres said no, 6 the function is not configured, 7 any
# other answer.

set -eu

REF="cgahfflzotplqsanetbb"
URL="https://$REF.supabase.co/functions/v1/relay-agent"
OUT="${TMPDIR:-/tmp}/hb-write-test.json"
KEYFILE="${CHRONOS_DEVICE_KEY:-$HOME/.chronos/device.key}"

if [ ! -f "$KEYFILE" ]; then
  echo "No device key at $KEYFILE." >&2
  echo "Run: chronos device enroll, approve the device in the portal, then run this again." >&2
  exit 2
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is not installed. Install it, or send the same POST with any client." >&2
  exit 3
fi

if ! command -v node >/dev/null 2>&1; then
  echo "node is not installed. Install Node, or send the same POST with any client." >&2
  exit 3
fi

BODY='{"table":"agent_events","rows":[{"agent":"laptop","severity":"info","source":"write-test.sh","message":"write path check"}]}'

if ! SIGS=$(node -e '
const fs = require("fs"), crypto = require("crypto");
const body = process.argv[2];
let sk;
try {
  sk = crypto.createPrivateKey(fs.readFileSync(process.argv[1], "utf8"));
} catch (e) {
  console.error("cannot read the device key: " + e.message);
  process.exit(1);
}
if (sk.asymmetricKeyType !== "ed25519") {
  console.error("the device key is not an Ed25519 key");
  process.exit(1);
}
const pub = crypto.createPublicKey(sk).export({ type: "spki", format: "der" }).toString("base64");
const ts = String(Date.now());
const sig = crypto.sign(null, Buffer.from(`${ts}.${body}`), sk).toString("base64");
process.stdout.write(pub + " " + ts + " " + sig);
' "$KEYFILE" "$BODY"); then
  echo "Could not sign with the device key at $KEYFILE." >&2
  exit 2
fi

set -f
set -- $SIGS
set +f
PUB="$1"
TS="$2"
SIG="$3"

CODE=$(curl -sS -o "$OUT" -w '%{http_code}' -X POST "$URL" \
  -H "content-type: application/json" \
  -H "x-device-pub: $PUB" \
  -H "x-chronos-ts: $TS" \
  -H "x-chronos-sig: $SIG" \
  --data "$BODY") || {
  echo "The call did not finish. Check the network, then run it again." >&2
  exit 7
}

echo "status $CODE"
cat "$OUT"
echo

case "$CODE" in
  200)
    echo "The signed write path works."
    exit 0
    ;;
  401)
    echo "The signature was refused. The device key is wrong, or the clock is more than 60 seconds off." >&2
    exit 4
    ;;
  403)
    echo "The device was refused. Approve it in the portal, then run this again." >&2
    exit 4
    ;;
  422)
    echo "The function reached Postgres and Postgres said no. Read detail above." >&2
    exit 5
    ;;
  503)
    echo "The function has no Supabase env, or it could not look up the device. Check the deployment." >&2
    exit 6
    ;;
  *)
    echo "Unexpected answer. Read the body above." >&2
    exit 7
    ;;
esac
