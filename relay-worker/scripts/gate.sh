#!/bin/sh
# The deploy gate, one command. Stops on the first red check (POLICY R7).
#
#   sh scripts/gate.sh
#
# Step 1 is the syntax pass. Steps 2 to 15 are the fourteen checks.
# Step 1 parses every .js file as an ES module (node --input-type=module --check
# < file), because plain `node --check file.js` exits 0 on a broken ES module
# under Node 22's module detection. .mjs files are modules by name already.
# Exit 0 means everything passed. Any other number names the step that failed.

set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$here"

n=1
printf 'gate %s: syntax\n' "$n"
for f in src/index.js src/core.js src/core-base.js src/core-keeper.js src/core-candles.js src/core-page.js src/intent-gate.js test/fake-kv.test.mjs test/keeper.test.mjs test/relay-agent.test.mjs test/relay-loop.test.mjs test/regression.test.mjs test/components.test.mjs test/trading.test.mjs test/docs.test.mjs test/rollback-doc.test.mjs test/executive-override-doc.test.mjs test/quoter-preflight.test.mjs test/intent-gate.test.mjs ../scripts/main-vp-release.mjs ../scripts/intent-preflight.mjs test/intent-preflight.test.mjs test/main-vp-release.test.mjs scripts/report.mjs scripts/worker-device.mjs skills/check.mjs
do
  case "$f" in
    *.js) node --input-type=module --check < "$f" || { printf '\ngate failed at step 1: syntax error in %s\n' "$f"; exit 1; } ;;
    *)    node --check "$f" || { printf '\ngate failed at step 1: syntax error in %s\n' "$f"; exit 1; } ;;
  esac
  printf '  ok %s\n' "$f"
done
sh -n scripts/termux-setup.sh
sh -n scripts/gate.sh
sh -n scripts/prove-live.sh
sh -n scripts/write-test.sh
printf '  ok scripts/termux-setup.sh scripts/gate.sh scripts/prove-live.sh scripts/write-test.sh\n'

for cmd in "node test/fake-kv.test.mjs" "node test/keeper.test.mjs" "node test/relay-agent.test.mjs" "node test/relay-loop.test.mjs" "node test/regression.test.mjs" "node test/components.test.mjs" "node test/trading.test.mjs" "node test/docs.test.mjs" "node test/rollback-doc.test.mjs" "node test/executive-override-doc.test.mjs" "node test/quoter-preflight.test.mjs" "node test/intent-gate.test.mjs" "node skills/check.mjs" "node test/intent-preflight.test.mjs" "node test/main-vp-release.test.mjs"
do
  n=$((n + 1))
  printf 'gate %s: %s\n' "$n" "$cmd"
  # Each check prints its own detail. A red one stops the gate here.
  if ! $cmd; then
    printf '\ngate failed at step %s: %s\n' "$n" "$cmd"
    printf 'Read the WHY, FIX, ALT and DOC lines above. A red check means no deploy.\n'
    exit "$n"
  fi
done

printf '\ngate clear: syntax and %s checks passed. Next: CLOUDFLARE_API_TOKEN=<token> npx --yes wrangler@4 deploy --name honeycomb-relay\n' "$((n - 1))"
