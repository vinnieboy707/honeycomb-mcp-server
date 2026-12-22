## 2026-12-22T14:23:10Z · agent: freebuff · device: freebuff-cloud · item: ready-add-post-errors-write-door-to-relay-worker · branch: main

- did: Add POST /errors to relay-worker/src/index.js with the RELAY_TOKEN bearer guard, six-field validation (400 names the missing field), 16384-byte body cap (413), Supabase POST to public.error_log, 201 with row id and 502 with the reason on failure; add test/errors-write.test.mjs with dummy bindings and a recording fake fetch, wire it into gate.sh and CI, and update route-count and token tests.
- next: Push main and wrap up.
- docs: CHANGELOG.md, relay-worker/README.md, relay-worker/COMPONENTS.md, docs/COMPONENTS.md, docs/DEPLOY.md, docs/RELAY-LIVE-VS-MAIN.md, relay-worker/POLICY.md, relay-worker/AGENTS.md, relay-worker/contract.json
- verify: sh relay-worker/scripts/gate.sh → exit 0 (21 checks passed); node test/errors-write.test.mjs → 31 pass, 0 fail
- done: Red proof: making the write path return 201 on failure made errors-write.test.mjs exit 1 (26 pass, 5 fail); restored, exit 0 (31 pass, 0 fail); gate exit 0.
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
