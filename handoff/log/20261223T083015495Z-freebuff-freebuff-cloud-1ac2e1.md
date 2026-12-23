## 2026-12-23T08:30:15Z · agent: freebuff · device: freebuff-cloud · item: offline-guard-errors-5xx-names-failing-step-and- · branch: main

- did: Added relay-worker/test/errors-step-name-guard.test.mjs: offline guard that every /errors 5xx answer names the failing step (http <status>, unreachable, response is not JSON, response has no row id, response is not an array, or the missing env name), and that no silent Supabase write failure answers 200 or reports ok. Red proofs: failed-write branch returning 200 gave exit 1 (10 pass, 8 fail); dropping step names gave exit 1 (15 pass, 3 fail). Green exit 0 (18 pass, 0 fail).
- next: Wire test/errors-step-name-guard.test.mjs into gate.sh and the relay CI workflow and update counts.
- verify: node test/errors-step-name-guard.test.mjs -> exit 0, 18 pass, 0 fail; scratch red copies -> exit 1 (10 pass 8 fail; 15 pass 3 fail)
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
