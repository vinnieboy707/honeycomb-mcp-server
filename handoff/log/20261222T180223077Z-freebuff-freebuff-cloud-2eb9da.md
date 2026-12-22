## 2026-12-22T18:02:23Z · agent: freebuff · device: freebuff-cloud · item: add-offline-proof-that-post-errors-answers-5xx-o · branch: main

- did: Added relay-worker/test/errors-write-fail.test.mjs: offline guard that POST /errors with a valid token and body answers a loud 5xx naming the write failure when Supabase refuses (non-2xx) or throws, never 200. Red proof on a scratch copy that returned 200: exit 1, 5 pass 7 fail. Restored: exit 0, 12 pass 0 fail.
- next: Wire the new test into gate.sh and the relay CI workflow.
- docs: none
- verify: node test/errors-write-fail.test.mjs -> exit 0, 12 pass 0 fail; scratch red copy -> exit 1, 5 pass 7 fail
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
