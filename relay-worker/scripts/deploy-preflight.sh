#!/bin/sh
# PURPOSE: Deploy-preflight.sh - check the five deploy names before any deploy (m319).
# deploy-preflight.sh - check the five deploy names before any deploy (m319).
#
#   sh relay-worker/scripts/deploy-preflight.sh
#
# Reads the required deploy variables by name only and prints SET or MISSING for
# each one. It never prints a value, not even a shortened or masked one:
#   CLOUDFLARE_API_TOKEN
#   CLOUDFLARE_ACCOUNT_ID
#   RELAY_TOKEN
#   SUPABASE_URL
#   SUPABASE_SERVICE_ROLE_KEY
#
# If CLOUDFLARE_API_TOKEN is present, it runs `wrangler deploy --dry-run` from
# relay-worker and reports the exit code and the last lines. A dry run uploads
# nothing and is not a deploy.
#
# Exit 0 = all five names are SET and the dry-run exited 0.
# Exit 1 = a name is missing (the FAIL line names the first missing variable in
#          the order above), or the dry-run failed, or npx is not installed.
#
# Test-only seam: RELAY_PREFLIGHT_WRANGLER names a shell script to run instead
# of `npx --yes wrangler@4`. Leave it unset in production; behaviour is then
# unchanged. No real secret is read or printed by this script.

set -u

HERE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1

# Check one name without printing or passing its value anywhere.
is_set() {
  case "$1" in
    CLOUDFLARE_API_TOKEN) [ -n "${CLOUDFLARE_API_TOKEN:-}" ] ;;
    CLOUDFLARE_ACCOUNT_ID) [ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] ;;
    RELAY_TOKEN) [ -n "${RELAY_TOKEN:-}" ] ;;
    SUPABASE_URL) [ -n "${SUPABASE_URL:-}" ] ;;
    SUPABASE_SERVICE_ROLE_KEY) [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ] ;;
    *) return 1 ;;
  esac
}

first_missing=""
for name in CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID RELAY_TOKEN SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY; do
  if is_set "$name"; then
    printf '%s SET\n' "$name"
  else
    printf '%s MISSING\n' "$name"
    if [ -z "$first_missing" ]; then
      first_missing=$name
    fi
  fi
done

dry_status=0
if is_set CLOUDFLARE_API_TOKEN; then
  printf 'dry-run: wrangler deploy --dry-run\n'
  log=$(mktemp) || {
    printf 'FAIL deploy preflight: mktemp failed for the dry-run log\n'
    exit 1
  }
  if [ -n "${RELAY_PREFLIGHT_WRANGLER:-}" ]; then
    # The stub takes the place of wrangler in tests only.
    (
      unset CLOUDFLARE_ACCOUNT_ID RELAY_TOKEN SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY
      cd "$HERE" && sh "$RELAY_PREFLIGHT_WRANGLER" deploy --dry-run
    ) > "$log" 2>&1
    dry_status=$?
  else
    if ! command -v npx >/dev/null 2>&1; then
      printf 'FAIL deploy preflight: npx is not installed; cannot run wrangler deploy --dry-run\n'
      rm -f "$log"
      exit 1
    fi
    # Keep the other four names away from wrangler: the dry run needs only the
    # token, and this stops any value from reaching the reported last lines.
    (
      unset CLOUDFLARE_ACCOUNT_ID RELAY_TOKEN SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY
      cd "$HERE" && npx --yes wrangler@4 deploy --dry-run
    ) > "$log" 2>&1
    dry_status=$?
  fi
  printf 'dry-run exit code: %s\n' "$dry_status"
  printf 'dry-run last lines:\n'
  tail -n 10 "$log"
  rm -f "$log"
else
  printf 'dry-run skipped: CLOUDFLARE_API_TOKEN is MISSING\n'
fi

if [ -n "$first_missing" ]; then
  printf 'FAIL deploy preflight: first missing variable: %s\n' "$first_missing"
  exit 1
fi
if [ "$dry_status" -ne 0 ]; then
  printf 'FAIL deploy preflight: wrangler deploy --dry-run exited %s\n' "$dry_status"
  exit 1
fi
printf 'deploy preflight clear: all five names are SET and the dry-run exited 0.\n'
exit 0
