## 2026-12-22T14:55:25Z · agent: freebuff · device: freebuff-cloud · item: ready-prove-all-routes-locally-with-wrangler-dev · branch: main

- did: Add relay-worker/scripts/prove-all-routes.sh: starts the real Worker with wrangler dev --local and dummy bindings, starts a local fake Supabase over HTTPS with a throwaway CA and dummy strings, reads all 21 routes from src/index.js and src/core.js, checks GET /health 200, GET /errors 401 no token and wrong token, POST /errors 201 with row id, missing detail 400 naming detail, fake Supabase 500 as 502 with reason, and every other route 401 with no token; prints routes checked 21 of 21, prints NOT COVERED and exits non-zero if uncovered, names a failed route, and stops the local Worker on exit. Wire it into gate.sh as step 3 and add the sh -n line to CI.
- next: Push main and wrap up.
- docs: docs/DEPLOY.md, CHANGELOG.md, relay-worker/README.md, relay-worker/POLICY.md, relay-worker/COMPONENTS.md
- verify: sh relay-worker/scripts/prove-all-routes.sh → exit 0 (routes checked: 21 of 21 that exist; route probes run: 24); sh relay-worker/scripts/gate.sh → exit 0 (gate clear: syntax and 23 checks passed)
- done: Red proof: making the missing-field case expect 201 made prove-all-routes.sh exit 1 (FAIL POST /errors (missing detail): expected 400 naming detail, got HTTP 400 {"ok":false,"error":"missing detail"}); restored, exit 0.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
