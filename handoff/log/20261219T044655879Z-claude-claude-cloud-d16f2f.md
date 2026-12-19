## 2026-12-19T04:46:55Z · agent: claude · device: claude-cloud · item: ready-relay-test-that-a-token-prefix-is-refused · branch: claude/ready-fixes-1

- did: relay tests refuse a token prefix and a longer token; length-check mutant of same() now dies
- next: none
- docs: READINESS.md, CHANGELOG.md
- verify: sh relay-worker/scripts/gate.sh → exit 0; with mutant → exit 2
- done: mutant red 2026-12-19T04:46:10Z (4 FAIL, gate exit 2); old test survived it 04:46:11Z; real gate green 04:46:15Z
- workspace: v? · kit 1.2.1 · node v22.24.0 · python 3.13.18 · linux · hooks on · env none
