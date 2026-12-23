## 2026-12-22T16:08:40Z · agent: freebuff · device: freebuff-cloud · item: ready-guard-tests-for-deploy-and-prove-live-proo · branch: main

- did: Record the m297 seam, pre-deploy proof call and both guard tests in docs/DEPLOY.md, relay-worker/README.md, POLICY.md, COMPONENTS.md and CHANGELOG.md, including both red proofs and the green counts.
- next: Run gate after docs, push main and wrap up.
- docs: CHANGELOG.md, docs/DEPLOY.md, relay-worker/README.md, relay-worker/POLICY.md, relay-worker/COMPONENTS.md
- verify: sh relay-worker/scripts/gate.sh -> exit 0, 25 checks passed; python3 -m unittest discover -s tests -> exit 0, 315 tests OK; both guard tests exit 0 (12 pass and 11 pass).
- done: Red proof 1: removing probe right-token made deploy-live-proof-guard exit 1 (FAIL three live checks reached the server -> saw 2 request(s); FAIL prints ok for the right-token check). Red proof 2: removing the pre-deploy prove call made deploy-preflight-guard exit 1 (FAIL pre-deploy prove-all-routes call ran -> stub prove script was not run; FAIL run exits 1 when the prove script fails -> exit 0). Restored, both exit 0.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
