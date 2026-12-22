## 2026-12-22T16:08:40Z · agent: freebuff · device: freebuff-cloud · item: ready-guard-tests-for-deploy-and-prove-live-proo · branch: main

- did: Add test/deploy-live-proof-guard.test.mjs and test/deploy-preflight-guard.test.mjs; both run deploy-and-prove.sh with --dry-run or RELAY_TEST_DEPLOY=1 against a local stub HTTP server with dummy values only. Wire both into gate.sh (steps 25 and 26, 25 checks total) and the relay CI workflow.
- next: Commit docs and CHANGELOG, run gate again, push main and wrap up.
- verify: node test/deploy-live-proof-guard.test.mjs -> exit 0, 12 pass 0 fail; node test/deploy-preflight-guard.test.mjs -> exit 0, 11 pass 0 fail; sh scripts/gate.sh -> exit 0, 25 checks passed.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
