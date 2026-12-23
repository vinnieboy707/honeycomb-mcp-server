## 2026-12-22T14:44:02Z · agent: freebuff · device: freebuff-cloud · item: ready-report-every-relay-error-to-post-errors-m2 · branch: main

- did: Add relay-worker/src/report.js with reportError (RELAY_TOKEN bearer, required row fields, 2000 ms hard timeout, true only on 201, loud stderr line and false on any failure, never throws). Call it from all 88 Worker catch handlers across index.js (45), core-base.js (11 including the toLoop .catch), core-candles.js (16), core-keeper.js (8) and core.js (8); the 3 inline page UI catches in core-page.js post to /errors from the client script. Thread env through the helpers that lacked it, and load index.js by file URL in tests so its report.js import resolves.
- next: Push main and wrap up.
- docs: docs/DEPLOY.md, CHANGELOG.md, relay-worker/README.md, relay-worker/POLICY.md, relay-worker/COMPONENTS.md
- verify: sh relay-worker/scripts/gate.sh → exit 0 (22 checks passed); node test/report-error.test.mjs → 18 pass, 0 fail
- done: Red proof: making reportError return true on a 500 made report-error.test.mjs exit 1 (15 pass, 3 fail); restored, exit 0 (18 pass, 0 fail); gate exit 0.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
