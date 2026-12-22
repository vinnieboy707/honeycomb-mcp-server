## 2026-12-22T17:18:22Z · agent: freebuff · device: freebuff-cloud · item: add-offline-post-errors-auth-and-bad-body-guard- · branch: main

- did: Add the bad-body cases to test/errors-write-guard.test.mjs: POST /errors with a valid token and a missing body or invalid JSON answers a loud 400 naming JSON, never 200 or 500, and writes no Supabase row. Wire the test into gate.sh syntax and run steps and the relay CI workflow. Red proof: weakening the bad-JSON reply from 400 to 200 on a scratch copy made the test exit 1 (8 pass, 4 fail); restored, exit 0 (12 pass, 0 fail).
- next: Update docs and CHANGELOG, run gate and full worker suite, push and wrap up.
- verify: node test/errors-write-guard.test.mjs -> red exit 1 (4 fail), restored exit 0 (12 pass 0 fail); sh -n scripts/gate.sh exit 0
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
