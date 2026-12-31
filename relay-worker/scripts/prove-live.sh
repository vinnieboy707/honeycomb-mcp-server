#!/bin/sh
# PURPOSE: Prove the live Worker has the current keeper history route.
# Prove the live Worker has the current keeper history route.
# No token is needed and none is stored. Read only.
#
#   sh scripts/prove-live.sh
#
# Step 1: /health must answer 200 {"ok":true}. The Worker is up.
# Step 2: /keeper/history with no token must answer 401. The route was added
#         after the earlier live build. A 404 means the old code is still live.

set -eu

BASE=${RELAY_URL:-https://honeycomb-relay.chronos707.workers.dev}

health=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/health")
if [ "$health" != "200" ]; then
  printf 'FAIL health: got HTTP %s from %s/health\n' "$health" "$BASE"
  exit 1
fi
printf 'ok   health: HTTP 200\n'

history=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/keeper/history")
if [ "$history" = "401" ]; then
  printf 'ok   history: HTTP 401, the keeper history route is live\n'
elif [ "$history" = "404" ]; then
  printf 'FAIL history: HTTP 404, the live Worker has no /keeper/history route\n'
  printf '     FIX  deploy the new code: CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay\n'
  exit 2
else
  printf 'FAIL history: expected 401, got HTTP %s\n' "$history"
  exit 3
fi

printf '\nlive proof clear: the Worker answers and the keeper history route is there.\n'
