#!/bin/sh
# Prove the live Worker, in two steps that a dry run cannot fake.
#
#   sh scripts/prove-live.sh
#
# Step 1: /health must answer 200 {"ok":true}. The Worker is up.
# Step 2: /candles with no token must answer 401. Only the new code has that route.
#         A 404 means the old code is still live, so the deploy did not land.
#
# No token is needed and none is stored. Read only.

set -eu

BASE=${RELAY_URL:-https://honeycomb-relay.chronos707.workers.dev}

health=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/health")
if [ "$health" != "200" ]; then
  printf 'FAIL health: got HTTP %s from %s/health\n' "$health" "$BASE"
  exit 1
fi
printf 'ok   health: HTTP 200\n'

candles=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/candles")
if [ "$candles" = "401" ]; then
  printf 'ok   candles: HTTP 401, the new route is live\n'
elif [ "$candles" = "404" ]; then
  printf 'FAIL candles: HTTP 404, the live Worker has no /candles route\n'
  printf '     FIX  deploy the new code: npx wrangler deploy\n'
  exit 2
else
  printf 'FAIL candles: expected 401, got HTTP %s\n' "$candles"
  exit 3
fi

printf '\nlive proof clear: the Worker answers and the new route is there.\n'
