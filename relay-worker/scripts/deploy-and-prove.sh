#!/bin/sh
# PURPOSE: Deploy-and-prove.sh - one command deploys honeycomb-relay, then proves.
# deploy-and-prove.sh - one command deploys honeycomb-relay, then proves
# GET /errors live three ways: no token answers 401, a wrong token answers 401,
# and the real RELAY_TOKEN answers 200.
#
#   sh relay-worker/scripts/deploy-and-prove.sh             # prove all routes, deploy, then prove
#   sh relay-worker/scripts/deploy-and-prove.sh --dry-run   # prove only, no deploy
#
# Before the deploy it runs relay-worker/scripts/prove-all-routes.sh. If that
# proof fails, it prints a FAIL line and exits 1, and no deploy runs.
#
# It reads CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and RELAY_TOKEN from the
# environment only. It refuses with exit 1 and a plain message if any is
# missing. It never prints a secret and never echoes the token in a command.
#
# Optional: RELAY_URL overrides the Worker base URL (default below).
# Tests only: RELAY_TEST_DEPLOY=1 skips wrangler and prints a stub line, and
# RELAY_PROVE_ALL_ROUTES names another prove-all-routes script. Leave both unset
# in production; defaults do not change.
# Exit codes: 0 all checks pass, 1 missing env name or failed check.

set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BASE=${RELAY_URL:-https://honeycomb-relay.chronos707.workers.dev}
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      printf 'usage: sh relay-worker/scripts/deploy-and-prove.sh [--dry-run]\n'
      exit 0
      ;;
    *)
      printf 'unknown argument: %s (use --dry-run or --help)\n' "$arg"
      exit 1
      ;;
  esac
done

missing=""
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || missing="$missing CLOUDFLARE_API_TOKEN"
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] || missing="$missing CLOUDFLARE_ACCOUNT_ID"
[ -n "${RELAY_TOKEN:-}" ] || missing="$missing RELAY_TOKEN"
if [ -n "$missing" ]; then
  printf 'missing required environment name(s):%s\n' "$missing"
  printf 'Set these names in the environment (or project Secrets), then run again. No value was read or printed.\n'
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  printf 'curl is not installed. Install it, then run again.\n'
  exit 1
fi

if [ "$DRY_RUN" = "0" ]; then
  PROVE_SCRIPT=${RELAY_PROVE_ALL_ROUTES:-$HERE/prove-all-routes.sh}
  printf 'pre-deploy proof: running the local all-route proof ...\n'
  if ! sh "$PROVE_SCRIPT"; then
    printf '\nFAIL pre-deploy proof: prove-all-routes.sh failed; no deploy ran.\n'
    exit 1
  fi
  if [ "${RELAY_TEST_DEPLOY:-0}" = "1" ]; then
    printf 'stub deploy: skipped wrangler deploy (test mode).\n'
  else
    if ! command -v npx >/dev/null 2>&1; then
      printf 'npx is not installed. Install Node, then run again.\n'
      exit 1
    fi
    export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
    printf 'deploying honeycomb-relay with wrangler@4 ...\n'
    cd "$HERE/.."
    npx --yes wrangler@4 deploy --name honeycomb-relay
    printf 'deploy finished.\n'
  fi
else
  printf 'dry-run: skipping deploy, running the three live checks only.\n'
fi

since=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
WRONG_TOKEN="m287-wrong-token-not-real"
failed=0

probe() {
  label=$1
  expected=$2
  header=$3
  if [ -n "$header" ]; then
    if ! code=$(curl -sS -o /dev/null -w '%{http_code}' -H "$header" "$BASE/errors?since=$since"); then
      code="000"
    fi
  else
    if ! code=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/errors?since=$since"); then
      code="000"
    fi
  fi
  if [ "$code" = "$expected" ]; then
    printf 'ok   errors %s: HTTP %s\n' "$label" "$code"
  else
    printf 'FAIL errors %s: expected HTTP %s, got HTTP %s at %s/errors\n' "$label" "$expected" "$code" "$BASE"
    failed=$((failed + 1))
  fi
}

probe "no-token" "401" ""
probe "wrong-token" "401" "Authorization: Bearer $WRONG_TOKEN"
probe "right-token" "200" "Authorization: Bearer $RELAY_TOKEN"

if [ "$failed" -ne 0 ]; then
  printf '\nFAIL live proof: %s of 3 checks failed.\n' "$failed"
  exit 1
fi
printf '\nlive proof clear: /errors answers 401, 401, then 200.\n'
