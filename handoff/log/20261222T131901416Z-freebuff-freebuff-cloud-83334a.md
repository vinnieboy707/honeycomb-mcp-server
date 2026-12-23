## 2026-12-22T13:19:01Z · agent: freebuff · device: freebuff-cloud · item: prove-get-errors-guard-locally-with-fake-binding · branch: HEAD

- did: Add relay-worker/test/errors-route-guard.test.mjs proving GET /errors 401 no token, 401 wrong token, and dummy-token upstream reach with the body naming the result; wire it into gate.sh as check 18.
- next: Add the m280 docs and CHANGELOG entry, then push main and confirm remote head.
- docs: relay-worker/scripts/gate.sh
- verify: node test/errors-route-guard.test.mjs tokenless/wrong-token/upstream → 0/0/0; red proof exit 1; sh relay-worker/scripts/gate.sh → 0
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
