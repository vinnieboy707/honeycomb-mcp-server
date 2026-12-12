# Mainnet readiness

The plain answer to "can this run against mainnet today, and what is left".

Scope: `relay-worker/` only. The keeper, the canon cells and the Supabase trading
tables are not in this workspace. This sheet does not clear them.

Source of the checklist: APEX Enterprise Engineering Governance Framework v3.0,
section X.10.1, the production readiness matrix. Each row below is one line of that
matrix, applied to this folder, with the evidence.

## The marks

- **GREEN** done, and a check holds it.
- **AMBER** the code is ready. One command from you closes it.
- **RED** not started, or blocked by a decision I cannot make.

## The sheet

| Domain | Item | Mark | Evidence | The one step that closes it |
| --- | --- | --- | --- | --- |
| Safety | The Worker holds no private key and never signs or sends | GREEN | `test/regression.test.mjs` checks `forbid:no_private_key`, `forbid:no_sign_call`, `forbid:no_send_raw`; 47 checks pass | none |
| Safety | No Supabase service key in the Worker | GREEN | check `forbid:no_service_role`; the key lives only in the edge function | none |
| Secrets | `RELAY_TOKEN` is a Worker secret, not a file | GREEN | `wrangler.toml` holds no value; `POLICY.md` R4; the token is scrubbed from every error body | none |
| Secrets | `RELAY_TOKEN` is set on the edge function | AMBER | the function answers `503` until it is set | `npx supabase secrets set RELAY_TOKEN=<value> --project-ref cgahfflzotplqsanetbb` |
| Chain reads | Two RPC hosts, second used when the first fails | GREEN | the behaviour test runs a first-host-down case and still writes the keeper line | none |
| Chain reads | The Aave Pool address and the `LiquidationCall` topic are frozen | GREEN | checks `const:aave_pool`, `const:liq_topic` | none |
| Money | Balance guards at 0.0002 ETH on both wallets | GREEN | the test sees both alert lines when the fake RPC reports low balances | none |
| Money | No USD number is invented | GREEN | the ledger counts events and debt assets only; policy R9 | none |
| Money | Cheap gas is reported | GREEN | the `info` line at or under 0.01 gwei; tested | none |
| Resilience | A failed block range is counted, not fatal | GREEN | `scan incomplete: N chunks failed` in the keeper line; tested | none |
| Resilience | Alert flood is capped | GREEN | one hour dedup per key; tested | none |
| Resilience | A thrown KV error answers JSON, not a 500 page | RED | no top level `try/catch` in `fetch` yet | I write patch 002; you apply it |
| Resilience | The page recovers from a failed load | GREEN | it writes a red line and retries every 15 seconds | none |
| Observability | The keeper writes a note and a day record | GREEN | `/stats` test; a failed call names the step | none |
| Observability | Structured logs with a trace id | RED | none. The Worker logs plain lines | a later change. Nothing depends on it today |
| Observability | A red alert reaches a phone | RED | no notify path. A red alert is a note only | you pick the ntfy topic; then I add the call |
| Reporting | A daily report with a fix and a link per problem | AMBER | `scripts/report.mjs`, tested three ways | a sender. The builder prints only |
| Writes | The Supabase write path exists and is narrow | AMBER | `relay-agent` with an allowlist; not deployed | `npx supabase functions deploy relay-agent --project-ref cgahfflzotplqsanetbb --no-verify-jwt` |
| Writes | The policy and device tables exist | AMBER | two SQL files, safe to run twice | paste both in the Supabase SQL editor |
| Identity | A note says which device wrote it | AMBER | patch `001-device-header.patch`, 14 new checks, applied and green in a clean copy | `git apply relay-worker/patches/001-device-header.patch` |
| Change control | A frozen fact cannot drift unseen | GREEN | 47 contract checks, each failure prints WHY, FIX, ALT, DOC | none |
| Change control | Every part has an input, an output and a failure line | GREEN | `test/components.test.mjs`, 104 checks | none |
| Change control | The checks run without you on a push | AMBER | `.github/workflows/relay.yml`, no third-party action except `checkout` | open the Actions tab and confirm the green mark |
| Recovery | Backups of the mailbox | RED | Cloudflare KV has no export in this setup. The ledger is the record that matters, and it is small | decide if you want a daily copy in Supabase. I can add it to the report |
| Recovery | Rollback of the Worker | AMBER | `npx wrangler rollback` returns to the last deploy | run it once now, so you know it works |
| Treasury | Multisig, timelock, signer separation | GREEN by scope | the Worker cannot touch funds. It reads balances only | none |
| Compliance | Rules are written, owned and testable | GREEN | `POLICY.md` R1 to R10 with a source for each | none |
| Infrastructure | Config is declarative | GREEN | `wrangler.toml` holds the KV id, the AI binding and both crons | none |
| Chaos | RPC outage, stale heartbeat, low balance, failed range | GREEN | all four are behaviour tests with a fake, not a real fault injector | none |

## Count

GREEN 17. AMBER 7. RED 4.

Nothing in this folder can move money, so a RED here does not risk capital. It risks
blindness: no push, no email sender, no KV copy, no JSON on a KV crash.

## The mainnet gate

Do not call the relay "mainnet ready" until these five are true:

1. Both test scripts and the component check are green on a push, seen in the Actions tab.
2. `relay-agent` is deployed and answers `200` to a test row with the token.
3. The four SQL files are run and `relay_policy_gaps` is empty.
4. The `X-Relay-Device` patch is applied and a note from a phone says `phone-a`.
5. A red alert reaches your phone, and a daily report reaches your inbox.

Five items, five checks. Item 5 needs the ntfy topic and a mail sender. The rest need
one command each.

## What this sheet does not cover

- The keeper wallet, its key and its spending rules. Not in this workspace.
- The trading tables in Chronos. Reading them was not asked for and not done.
- The Python part of the repo. Not in this workspace.
- The `canon/` cells. Not in this workspace.
