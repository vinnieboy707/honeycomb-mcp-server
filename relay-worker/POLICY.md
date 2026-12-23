# Relay policy

The rules of this folder, and how each rule is enforced.

Source: **APEX Enterprise Engineering Governance Framework v3.0**, sections I, III,
V, VIII and X, and our own safety limits. The framework is a Google Doc:

- [MASTER - APEX Enterprise Engineering Governance Framework v3](https://docs.google.com/document/d/1KSqDIGQbPZc0gqy0RijW1zV3PvsrU6yBhVoA-VMitbY/edit)
- [MASTER - APEX Validation & Compliance Suite v1](https://docs.google.com/document/d/1gp7Go0nWxeInwtJXx7GscRQsGYVxTGo6mPhVWxOl23U/edit)
- [MASTER - Honeycomb Cloud MCP Server Mind State and Runbook](https://docs.google.com/document/d/18Xv18DtjZNkQtzqB3LtngrdKsgDqKJ9bDP0X_toh3TY/edit)

The framework says a system is not ready because it compiles. It is ready when the
failure modes are mapped, the rollback is tested and the controls are measured. This
folder is small, so we apply that to the parts we own: the routes, the constants, the
secret and the write path to Supabase.

## The rules

R1. No route disappears. Each route in `contract.json` must stay in the Worker source
(`src/index.js` and `src/core.js`) and in `README.md`. Every route in the Worker also
has a line in `docs/RELAY-LIVE-VS-MAIN.md`, `relay-worker/COMPONENTS.md`, and
`docs/COMPONENTS.md`; `test/docs.test.mjs` and `test/components.test.mjs` enforce the
lists. (Framework I.2, X.10.1)

R2. No constant drifts. The Aave Pool address, the `LiquidationCall` topic, the two
keeper addresses, the AI model ids, the heartbeat key, the day key and the two time
windows are frozen. `test/regression.test.mjs` reads both Worker source files. (I.2,
IV.4.1)

R3. No wallet key, no transaction signing, no send. The Worker holds no wallet or
transaction key, and it never signs or sends a transaction. It holds the Ed25519 device
key `RELAY_DEVICE_KEY` of the approved device `relay-worker`, a Worker secret that only
signs project loop copies to `relay-agent`; the owner revokes it in the portal. It also
holds one Supabase key for the `/errors` pair only: `GET /errors` reads
`public.error_log` (fallback `public.cell_log`), `POST /errors` writes one validated
row to `public.error_log`, and the key is never logged or echoed. Every other route
holds no Supabase key. (III.3.1, IX.9.1)

R4. One secret, one place. `RELAY_TOKEN` and `RELAY_DEVICE_KEY` are Worker secrets.
`relay-agent` reads neither: it checks device signatures. A secret is never in a file of
this repo, a log, KV, a screenshot or this document. (II.2.3)

R5. Every write is named. The edge function writes a short allowlist of columns only.
The loop door writes through `loop_event_write` only, with project `relay`, mode `live`
and the relay kinds forced. A new column needs a line in `supabase/README.md` first. (III.3.1)

R6. A change is disclosed. A change to a frozen fact needs the reason in the commit
message and a line in `README.md`. A silent change is a regression. (VIII.8.1)

R7. The check runs before the deploy. ESLint, the local all-route proof and all
twenty-seven checks must pass, and `sh scripts/gate.sh` runs the syntax pass, ESLint,
the local all-route proof and all twenty-seven in one command:
`sh scripts/prove-all-routes.sh`, `node test/fake-kv.test.mjs`, `node test/keeper.test.mjs`,
`node test/relay-agent.test.mjs`, `node test/relay-loop.test.mjs`,
`node test/regression.test.mjs`, `node test/components.test.mjs`,
`node test/trading.test.mjs`, `node test/docs.test.mjs`,
`node test/rollback-doc.test.mjs`, `node test/executive-override-doc.test.mjs`,
`node test/errors-route.test.mjs`, `node test/errors-route-guard.test.mjs`, `node test/errors-write.test.mjs`, `node test/errors-write-guard.test.mjs`, `node test/errors-write-fail.test.mjs`, `node test/errors-step-name-guard.test.mjs`, `node test/report-error.test.mjs`, `node test/error-path.test.mjs`, `node test/token-split.test.mjs`, `node test/quoter-preflight.test.mjs`,
`node test/intent-gate.test.mjs`, `node skills/check.mjs`,
`node test/intent-preflight.test.mjs`, `node test/main-vp-release.test.mjs`,
`node test/deploy-live-proof-guard.test.mjs`, `node test/deploy-preflight-guard.test.mjs`, and `node test/deploy-secret-preflight-guard.test.mjs`. A
deploy with a red check is not allowed. (V.5.1, VIII.8.2)

R8. Documentation is part of the product. A route with no README line is an
undocumented route. A word with two meanings gets a row in `GLOSSARY.md`. Every
route, cron, KV key, and config value is listed from the code and checked by
`test/docs.test.mjs`. (X.10.1)

R9. Money is not guessed. The ledger counts liquidations and debt assets. It prints
no USD value, because a value needs token decimals and an oracle. The hourly candle
prints a price computed from the pool's own `sqrtPriceX96` and the decimals its two
tokens report on chain. It is a pool ratio, not an oracle quote. (I.1.3, V.5.3)

R10. The relay fails open for the mailbox and closed for the money. If Supabase is
down, KV keeps working. If the token is wrong, nothing is written. A copy to the project
loop never holds up or fails a request. A core failure returns JSON and logs a line; a
keeper failure returns JSON and logs a line. (VII.7.3)

R11. A claim has a check or a label. Every rule in this file has one name that works in
`POLICY.md`, in `relay_policy_rules` and in the test output. Every other statement
about what the code does is either held by a check, or listed under "What is not
enforced yet" or marked NO in the gate table. A claim with neither is a lie, however
small. (X.10.1, VIII.8.1)

R12. Recording is not moving money. The relay reads, records and alerts. It holds no
key, never signs and never sends. The plan for a trader, and the caps it must obey,
live in `TRADING.md` and in the `trading` row of `contract.json`. The signer is not
built. A read-only preflight script exists with no key and no send path. A part that
holds a wallet or transaction key is never in this folder; the loop device key of R3
signs no transaction. (III.3.1, X.10.1)

## Where each rule is enforced

| Rule | Enforced by | Fails when |
| --- | --- | --- |
| R1 | `test/regression.test.mjs`, `test/components.test.mjs`, `test/docs.test.mjs` | a route or a route line in the docs is gone |
| R2 | `test/regression.test.mjs`, checks `const:*` over both source files | a frozen string changed |
| R3 | `test/regression.test.mjs` and `test/trading.test.mjs`, checks `forbid:*` over both source files | unsafe text entered the Worker |
| R4 | review, plus the token scrub in `src/core.js` and `src/index.js`; `test/relay-loop.test.mjs` checks no KV value holds the token or the device key | a token or the device key could reach a log, KV or an error body |
| R5 | `supabase/functions/relay-agent/index.ts` allowlist, and its loop door with project `relay`, mode `live` and the relay kinds forced; `test/relay-agent.test.mjs`, `test/regression.test.mjs` checks `loop:*` | a column outside the list is sent, or a loop row could name another project, mode or kind |
| R6 | this file and the commit rule | a frozen fact changes with no reason |
| R7 | `scripts/gate.sh`, the syntax pass and twenty-seven checks, run before the deploy | a check is red |
| R8 | `test/regression.test.mjs`, check `docs:*`; `test/docs.test.mjs` | README lost a route, or a route, cron, key, config value, or deploy command is missing |
| R9 | review of `src/core.js`, plus the known-price check in `test/fake-kv.test.mjs` | a USD number is invented, or the candle price stops matching the square root it reads |
| R10 | `src/core.js` and `src/index.js` guards and logs, the loop copy under `ctx.waitUntil`, review, `test/relay-agent.test.mjs` | a missing binding or RPC stops the mailbox silently, or a slow or failing loop copy changes an answer |
| R11 | `test/regression.test.mjs`, checks `rule:*` | a rule in this file has no row in `relay_policy_rules`, or a row has no rule here |
| R12 | `test/trading.test.mjs` and `test/regression.test.mjs`, checks `trading:*` | a cap drifts, trading or signing text enters the Worker, or the plan names a signer that does not exist |

## Voting and executive decisions

Voting is open to every bot, cell and council seat. Executive decisions can be
overridden by Chenzo only. No bot, cell, relay or automatic process may override,
veto or reverse an executive decision of Chenzo or the main VP. Chenzo's override
is logged as his and only his.

This does not change the 13-seat vote rule, the 75% threshold, the veto rules, or
the pending P-0001 vote record. `test/executive-override-doc.test.mjs` guards this
rule in `docs/COUNCIL.md` and this file.

## The disclosure format

When a frozen fact is wrong and must change, the check prints four lines:

```
FAIL const:dedup_window
     WHY  The code no longer holds: const ALERT_DEDUP_MS = 60 * 60 * 1000 One hour of alert dedup. A smaller value floods the phone.
     FIX  Put this exact text back: const ALERT_DEDUP_MS = 60 * 60 * 1000
     ALT  Change contract.json in the same commit, write the reason in the commit message, and add a line to README.md. A silent change is a regression.
     DOC  https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md#endpoints
```

WHY says what broke and what it costs. FIX says how to put it back. ALT says how to
change the rule on purpose. DOC is the page to read first. Every failure has all four.
A failure with no alternative is a safety limit (R3), and the ALT line says so.

## Supabase side

`supabase/sql/policy_rules.sql` creates `relay_policy_rules`. Each row has the rule id,
the area, the rule, what enforces it and the doc link. The rule ids match the ids in
`contract.json` and in the test output, so one name works in GitHub, Supabase and the
terminal.

The table has row level security on and no policy, so only the service role reads it.
The view `relay_policy_gaps` lists every active rule with no enforcement. An empty view
is the goal.

## The framework gates, against this folder

Section X.10.1 of the framework says a system is not certified until all ten rows are
verified. This folder does not certify the system. It reports where it stands, so no
reader is misled.

| Gate | Requirement (framework X.10.1) | Here | Evidence |
| --- | --- | --- | --- |
| Security | External audit complete | NO | No audit. One reviewer only. |
| Testing | Coverage thresholds achieved | PARTLY | Twelve relay checks pass. No coverage number is measured. |
| Deployment | Rollback validated | NO | Deploy is manual and no rollback was tested. |
| Observability | Monitoring operational | PARTLY | One JSON line per core request. Keeper routes log delivery events. No dashboard, no uptime alert in this folder. |
| Governance | Approvals documented | PARTLY | R1 to R12 are written. No approval record exists. |
| Recovery | DR exercises completed | NO | No restore drill was run. |
| Financial Controls | Treasury protections active | MET, Worker only | R3: the Worker holds no key and never signs or sends. |
| Compliance | Policies enforced | PARTLY | `relay_policy_gaps` lists the gaps. Nothing blocks a deploy on it. |
| Infrastructure | IaC verified | NO | `wrangler.toml` is config, not managed infrastructure with state. |
| AI Governance | Human review mandatory | PARTLY | Rule R6 asks for disclosure. No tool enforces it. |

Count: 1 met, 4 partly, 5 not met. A reader who wants a certified system reads this
row set first, not the framework.

## What is not enforced yet

Say it plainly:

- The Supabase rows are a record, not a gate. Nothing blocks a deploy on them.
- The twelve checks run in GitHub Actions on every push to `relay-worker/`, on pull
  requests, and once a day at 15:20 UTC (`.github/workflows/relay.yml`). They report;
  they do not stop anything. The Cloudflare deploy is a manual command on one laptop,
  so the gate is a signal you must read, not a lock.
- The Cloudflare deploy is manual. There is no canary and no staged rollout, because
  the Worker is one bundle on the free plan.
- "Synchronous 100 percent of the time" is not a thing a script can promise. What we
  can promise: one frozen contract, twelve checks, one rule table, and a hash check of
  each pushed file (`git hash-object` against the GitHub blob sha). Anything more is a
  claim, not a control.
