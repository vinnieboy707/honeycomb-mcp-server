## 2026-12-22T13:33:27Z · agent: freebuff · device: freebuff-cloud · item: ready-pin-a-javascript-linter-for-relay-worker · branch: main

- did: Run pinned ESLint inside relay-worker/scripts/gate.sh as step 2 and in the relay CI workflow; record the m285 lint rules, red/green proof and counts in README, POLICY and CHANGELOG.
- next: none
- docs: relay-worker/README.md, relay-worker/POLICY.md, CHANGELOG.md
- verify: cd relay-worker && npm run lint → exit 0; sh relay-worker/scripts/gate.sh → exit 0, 19 checks incl lint; python3 -X dev -W error -m unittest discover -s tests → 315 tests OK exit 0; red: unused const made lint exit 1 and gate exit 2
- done: ESLint 10.17.0 pinned with @eslint/js 10.0.1 and lockfile; npm run lint exit 0 with 0 findings; gate step 2 runs lint and exits 2 on a finding; gate exit 0; 315 Python tests OK
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
