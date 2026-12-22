## 2026-12-22T14:43:51Z · agent: freebuff · device: freebuff-cloud · item: ready-report-every-relay-error-to-post-errors-m2 · branch: main

- did: Document reportError and the m292 reporting in DEPLOY, README, POLICY, COMPONENTS and CHANGELOG; state that reporting goes live only after the deploy and the rows stay local until then, and update the gate count to twenty-one checks.
- next: Commit report.js, the catch call sites, tests, gate and CI wiring.
- docs: docs/DEPLOY.md, CHANGELOG.md, relay-worker/README.md, relay-worker/POLICY.md, relay-worker/COMPONENTS.md
- verify: sh relay-worker/scripts/gate.sh → exit 0 (22 checks passed)
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
