## 2026-12-22T16:08:25Z · agent: freebuff · device: freebuff-cloud · item: ready-guard-tests-for-deploy-and-prove-live-proo · branch: main

- did: Add two test-only seam names to deploy-and-prove.sh (RELAY_TEST_DEPLOY=1 stub deploy, RELAY_PROVE_ALL_ROUTES alternate prove script) and wire the pre-deploy prove-all-routes call with a clear FAIL line and exit 1 before the deploy.
- next: Add the two guard tests, wire them into gate.sh and CI, and record the red/green proof.
- verify: sh -n relay-worker/scripts/deploy-and-prove.sh -> exit 0; red: removing the right-token probe made deploy-live-proof-guard exit 1; removing the pre-deploy prove call made deploy-preflight-guard exit 1; restored both exit 0.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
