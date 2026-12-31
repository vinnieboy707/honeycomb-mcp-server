# Docs index

This file lists the documents under `docs/` and the relay docs that live in
`relay-worker/`. It is checked by `relay-worker/test/docs.test.mjs`.

## Relay deploy and rollback

- [DEPLOY.md](DEPLOY.md) — the one-line deploy-and-prove command for `honeycomb-relay` and its `--dry-run` mode.
- [RELAY-DEPLOY-ROLLBACK.md](RELAY-DEPLOY-ROLLBACK.md) — pre-deploy gate, required secrets, token scope, KV backup, the deploy command, and the rollback path with post-rollback checks.

## Relay

- [RELAY-LIVE-VS-MAIN.md](RELAY-LIVE-VS-MAIN.md) — live routes compared with `main`, the deploy command, and the live probe result.
- [WEBHOOKS-RELAY.md](WEBHOOKS-RELAY.md) — keeper webhook event kinds, HMAC, dedupe, retries, history, replay, and pause.
- [TRADE-INTENT-EXECUTOR.md](TRADE-INTENT-EXECUTOR.md) — read-only trade intent rules and caps; no sign or send path.
- [../relay-worker/README.md](../relay-worker/README.md) — Worker routes, crons, KV keys, secrets, and deploy steps.
- [../relay-worker/MAINNET.md](../relay-worker/MAINNET.md) — mainnet readiness and open deploy steps.
- [../relay-worker/POLICY.md](../relay-worker/POLICY.md) — relay rules, including the gate before deploy.

## Governance and records

- [COMPONENTS.md](COMPONENTS.md) — every surface with owner cell and verify step.
- [COUNCIL.md](COUNCIL.md) — cell architecture and rules.
- [QUEUE.md](QUEUE.md) — the execution queue.
- [SESSIONS.md](SESSIONS.md) — session records.
- [VOCABULARY.md](VOCABULARY.md) — banned words and the escalation ladder.
- [PROOFS.md](PROOFS.md) — proof sheet with read times.
- [F9-SCORECARD-2026-12-18.md](F9-SCORECARD-2026-12-18.md) — F9 audit scorecard with command outputs, exit codes, score and gaps.
- [PROPOSAL-MAX-TRADE-USD-2026-12-17.md](PROPOSAL-MAX-TRADE-USD-2026-12-17.md) — cap change proposal.
- [ROUTE-MEASURE-2026-12-17.md](ROUTE-MEASURE-2026-12-17.md) — fee-tier route measurements.
- [POLICY-LIMITS-WEETH-WETH-2026-12-18.md](POLICY-LIMITS-WEETH-WETH-2026-12-18.md) — weETH/WETH 0.01% policy-limit measurement: $50, $75 and $100 sizes and gas price caps for 30 bps net.
- [ROUTE-HUNT-2026-12-18.md](ROUTE-HUNT-2026-12-18.md) — fresh mainnet and Base route hunt at $50 under the full rule set: no route clears.
- [ATTEMPTS-2026-12-18.md](ATTEMPTS-2026-12-18.md) — flash-loan profit attempt loop batches 1–4: 22 attempts (Arbitrum, mainnet, Base), 22 failed, 0 made money; audits with required commit SHAs, code changes and batch-4 cap-bound finding.
- [FLOOR-GAS-PLUS-CENT-2026-12-18.md](FLOOR-GAS-PLUS-CENT-2026-12-18.md) — m124 mainnet re-measurement under profit floor = gas + $0.01 at fresh block 26655502: 2 of 16 candidates clear at $50, 14 blocked (gas + $0.01, $50 cap, allowlist), cap-raise deltas and tradeoffs; corrected by m125 (the live floor adds gas + L1 to the cent).
- [M125-MAINNET-BATCH-2026-12-18.md](M125-MAINNET-BATCH-2026-12-18.md) — m125 mainnet-first batch under the live gas + L1 + $0.01 floor at block 26657444: 16 attempts, 0 pass, 16 REFUSE (8 net negative), all G-E01..G-E16 audits and tests in aave commit db13242; fresh m100 re-quotes 0/8 clear; old m100/m103/m111/m116 rows 5/22 clear.
- [REPO-PROOFS-2026-12-18.md](REPO-PROOFS-2026-12-18.md)
- [CONNECTIONS-2026-12-18.md](CONNECTIONS-2026-12-18.md) — connection map for relay, MCP server, cells and ledger callers, with the swallowed errors fixed and the tests that guard them. — `g-repo-*` queue slice: 78 rows checked against fresh GitHub heads and local gates; 66 marked done, 12 left queued with blockers (10 not listed in proof sheet, 2 release gates red).

- [canon/env-cross-repo-2026-12-23.md](canon/env-cross-repo-2026-12-23.md) — environment variable names present in this repo's files for the other two relied-on repos (`aave-keeper-base`, `honeycomb-cells`); m338.

## Skills

- [skills/](skills/) — relay and Honeycomb working rules: money-safe coding, Honeycomb ops, doc-to-policy, accuracy, and cloud resources.

## Coverage

- [COVERAGE_MAP.md](COVERAGE_MAP.md) — every exported function, service, workflow, schema and entry point with its test or gap.

## File purposes

- [FILE_PURPOSES.md](FILE_PURPOSES.md) — what every file in this repo is for.
