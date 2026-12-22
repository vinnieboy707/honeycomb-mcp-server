## 2026-12-22T13:33:27Z · agent: freebuff · device: freebuff-cloud · item: ready-pin-a-javascript-linter-for-relay-worker · branch: main

- did: Pin eslint 10.17.0 and @eslint/js 10.0.1 in relay-worker/package.json with a lockfile, add eslint.config.js with Worker/Node globals and commented rule choices, and fix all 67 lint findings.
- next: Wire npm run lint into relay-worker/scripts/gate.sh and the relay CI workflow, record the m285 docs and CHANGELOG, close the item and push.
- docs: relay-worker/eslint.config.js
- verify: cd relay-worker && npm run lint → exit 0, 0 errors, 0 warnings
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
