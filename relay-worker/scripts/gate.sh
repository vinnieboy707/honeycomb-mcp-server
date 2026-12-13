#!/bin/sh
# The deploy gate, one command. Stops on the first red check (POLICY R7).
#
#   sh scripts/gate.sh
#
# Exit 0 means every check passed. Any other number names the check that failed.

set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$here"

n=0
for cmd in \
  "node test/fake-kv.test.mjs" \
  "node test/regression.test.mjs" \
  "node test/components.test.mjs" \
  "node test/trading.test.mjs" \
  "node skills/check.mjs"
do
  n=$((n + 1))
  printf 'gate %s: %s\n' "$n" "$cmd"
  # The check prints its own detail. A red one stops the gate here.
  if ! $cmd; then
    printf '\ngate failed at check %s: %s\n' "$n" "$cmd"
    printf 'Read the WHY, FIX, ALT and DOC lines above. A red check means no deploy.\n'
    exit "$n"
  fi
done

printf '\ngate clear: %s checks passed. Next: npx wrangler deploy\n' "$n"
