#!/bin/sh
# write-test.sh - one write to the Chronos table through the relay-agent function.
# It proves the Supabase write path end to end: the function, its token, the
# allowlist and the table.
#
# It holds no secret. The token comes from RELAY_TOKEN in your shell, the same value
# as the Worker secret of the same name.
#
#   export RELAY_TOKEN=...
#   sh scripts/write-test.sh
#
# Exit codes: 0 ok, 2 no token, 3 no curl, 4 bad token, 5 Postgres said no,
# 6 the function has no secret, 7 any other answer.

set -eu

REF="cgahfflzotplqsanetbb"
URL="https://$REF.supabase.co/functions/v1/relay-agent"
OUT="${TMPDIR:-/tmp}/hb-write-test.json"

if [ -z "${RELAY_TOKEN:-}" ]; then
  echo "RELAY_TOKEN is not set." >&2
  echo "Run: export RELAY_TOKEN=<the value of the Worker secret>" >&2
  exit 2
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is not installed. Install it, or send the same POST with any client." >&2
  exit 3
fi

BODY='{"table":"agent_events","rows":[{"agent":"laptop","severity":"info","source":"write-test.sh","message":"write path check"}]}'

CODE=$(curl -sS -o "$OUT" -w '%{http_code}' -X POST "$URL" \
  -H "Authorization: Bearer $RELAY_TOKEN" \
  -H "content-type: application/json" \
  --data "$BODY") || {
  echo "The call did not finish. Check the network, then run it again." >&2
  exit 7
}

echo "status $CODE"
cat "$OUT"
echo

case "$CODE" in
  200)
    echo "The write path works."
    exit 0
    ;;
  401)
    echo "The token is wrong, or it is not the same value as the function secret." >&2
    exit 4
    ;;
  422)
    echo "The function reached Postgres and Postgres said no. Read detail above." >&2
    exit 5
    ;;
  503)
    echo "The function has no RELAY_TOKEN secret. Set it in the Supabase dashboard." >&2
    exit 6
    ;;
  *)
    echo "Unexpected answer. Read the body above." >&2
    exit 7
    ;;
esac
