#!/usr/bin/env bash
# PURPOSE: Check:all for honeycomb-mcp-server — every check, non-zero on any failure or warning.
# check:all for honeycomb-mcp-server — every check, non-zero on any failure or warning.
set -uo pipefail
cd "$(dirname "$0")"
fail=0

run() {
  local name="$1"; shift
  local log
  log="$(mktemp)"
  "$@" >"$log" 2>&1
  local code=$?
  # Node prints ExperimentalWarning for its own built-in stripTypeScriptTypes feature;
  # that is a runtime notice, not a warning from repository code, so it is excluded.
  if grep -Ev '\(node:[0-9]+\) ExperimentalWarning:' "$log" | grep -Eq '(^|[[:space:]])(WARNING|Warning)([[:space:]:]|$)|[A-Za-z]+Warning:'; then
    echo "FAIL  $name (warning in output)"
    grep -E '(^|[[:space:]])(WARNING|Warning)([[:space:]:]|$)|[A-Za-z]+Warning:' "$log" | grep -v 'ExperimentalWarning:' | head -5
    code=1
  fi
  if [ "$code" -ne 0 ]; then
    echo "FAIL  $name exit $code"
    tail -20 "$log"
    fail=1
  else
    echo "PASS  $name exit 0"
  fi
  rm -f "$log"
}

run "syntax" python3 -m compileall -q honeycomb scripts tests honeycomb_mcp_server.py pickle_rick_terminal.py
run "unit tests (-X dev -W error)" python3 -X dev -W error -m unittest discover -s tests
run "handoff kit tests" node --test .agents/test/handoff.test.mjs
run "agent rules guard" python3 scripts/check_agent_rules.py
run "rule tests guard" node scripts/check-rule-tests.mjs
run "conformance check" python3 scripts/conformance_check.py

if [ ! -x relay-worker/node_modules/.bin/eslint ]; then
  (cd relay-worker && npm ci --no-audit --no-fund) >/tmp/mcp_npmci.log 2>&1
  if [ $? -ne 0 ]; then
    echo "FAIL  relay-worker npm ci (see /tmp/mcp_npmci.log)"
    fail=1
  fi
fi
run "relay-worker gate (27 checks + lint + route proof)" sh relay-worker/scripts/gate.sh

if [ "$fail" -ne 0 ]; then
  echo "check:all FAILED"
  exit 1
fi
echo "check:all PASSED"
exit 0
