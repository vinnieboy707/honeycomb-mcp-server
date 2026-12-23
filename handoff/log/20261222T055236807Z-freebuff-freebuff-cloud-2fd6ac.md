## 2026-12-22T05:52:36Z · agent: freebuff · device: freebuff-cloud · item: prove-relay-token-split-for-keeper-routes-and-co · branch: main

- did: Add token-split.test.mjs proving /keeper* refuses RELAY_TOKEN and accepts KEEPER_TOKEN, /note and /errors refuse KEEPER_TOKEN and accept RELAY_TOKEN, and no code or doc names the missing token env var; add gate entry and m256 docs line with source dd2004f1 and read time 2026-12-21 15:17 PT.
- next: Chenzo confirms no deploy is needed; aave-keeper-base docs updated separately for m256.
- docs: relay-worker/README.md, relay-worker/POLICY.md, docs/RELAY-LIVE-VS-MAIN.md, CHANGELOG.md
- verify: sh relay-worker/scripts/gate.sh -> exit 0 (17 checks); node relay-worker/test/token-split.test.mjs -> 16 pass, exit 0; red: keeperTokenOk RELAY_TOKEN exit 1, core tokenOk KEEPER_TOKEN exit 1, doc missing name exit 1
- done: gate 17 checks exit 0; token-split 16 pass exit 0
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
