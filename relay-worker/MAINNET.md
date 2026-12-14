# Mainnet readiness

The plain answer to "can this run against mainnet today, and what is left".

Scope: `relay-worker/` only. The keeper, the canon cells and the Supabase trading
tables are not in this workspace. This sheet does not clear them.

Source of the checklist: APEX Enterprise Engineering Governance Framework v3.0,
section X.10.1, the production readiness matrix. Each row is one line of that matrix.

## The marks

- **GREEN** done, and a check holds it.
- **AMBER** the code is ready. One command from you closes it.
- **RED** not started, or blocked by a decision I cannot make.

## The sheet

| Domain | Item | Mark | Evidence | The one step that closes it |
| --- | --- | --- | --- | --- |
| Safety | No private key. It never signs or sends | GREEN | `forbid:no_private_key`, `no_sign_call`, `no_send_raw`; 48 pass | none |
| Safety | No Supabase service key | GREEN | `forbid:no_service_role`; the key is only in the edge function | none |
| Secrets | `RELAY_TOKEN` is a Worker secret | GREEN | no value in `wrangler.toml`; R4; scrubbed from every error | none |
| Secrets | It is set on the edge function | GREEN | no token gives `401`; a missing secret would give `503` | none |
| Chain reads | Two RPC hosts, the second used on failure | GREEN | a first-host-down case still writes the keeper line | none |
| Chain reads | Pool address and `LiquidationCall` topic frozen | GREEN | `const:aave_pool`, `const:liq_topic` | none |
| Money | Guards at 0.0002 ETH on both wallets | GREEN | both alert lines appear on low balances | none |
| Money | No USD number is invented | GREEN | the ledger counts events and assets; R9 | none |
| Money | Cheap gas is reported | GREEN | the `info` line at or under 0.01 gwei; tested | none |
| Resilience | A failed block range is counted | GREEN | `scan incomplete: N chunks failed`; tested | none |
| Resilience | Alert flood is capped | GREEN | one hour dedup per key; tested | none |
| Resilience | A KV fault answers JSON, not a 500 page | GREEN | one guard covers all routes; `500 {ok:false}`, token scrubbed. 3 checks | none |
| Resilience | The page recovers from a failed load | GREEN | red line, then a retry every 15 seconds | none |
| Observability | A keeper note and a day record | GREEN | `/stats` test; a failure names the step | none |
| Observability | One log line per request, no token | GREEN | `{route,status,ms,device}` in JSON. 1 check | none |
| Observability | A red alert reaches a phone | AMBER | posts to ntfy when `NTFY_TOPIC` is set. 5 checks. No topic gives `pushed:"off"` | `npx wrangler secret put NTFY_TOPIC` |
| Reporting | A report with a fix and a link per problem | AMBER | the 15:17 run mails it through Resend; `POST /report` sends it now. 32 behaviour checks with a fake Resend | set `RESEND_API_KEY` and `REPORT_TO`, deploy, then one `POST /report` |
| Writes | The Supabase path is narrow | AMBER | `relay-agent` deployed, version 4, `verify_jwt` off. No real write yet | `sh scripts/write-test.sh`, below |
| Writes | The policy and device tables exist | AMBER | two SQL files, safe to run twice | paste both in the SQL editor |
| Identity | A note says which device wrote it | GREEN | `X-Relay-Device` is kept on note and heartbeat. 14 checks | none |
| Change control | A frozen fact cannot drift unseen | GREEN | 48 contract checks, each prints WHY, FIX, ALT, DOC | none |
| Change control | Every part has input, output, failure line | GREEN | `test/components.test.mjs`, 112 checks | none |
| Change control | The checks run without you on a push | AMBER | `.github/workflows/relay.yml`, only `checkout` | open the Actions tab, confirm green |
| Recovery | Backups of the mailbox | RED | KV has no export here; the ledger is small | decide on a daily copy in Supabase |
| Recovery | Rollback of the Worker | AMBER | `npx wrangler rollback` returns to the last deploy | run it once now |
| Treasury | Multisig, timelock, signer separation | GREEN by scope | it cannot touch funds, it reads balances | none |
| Compliance | Rules are written, owned and testable | GREEN | `POLICY.md` R1 to R10 with a source for each | none |
| Infrastructure | Config is declarative | GREEN | `wrangler.toml` holds the KV id, the AI binding, both crons | none |
| Chaos | RPC outage, stale beat, low balance, failed range | GREEN | four behaviour tests with a fake, not a real injector | none |

## Count

GREEN 22. AMBER 6. RED 1.

One red is left: no backup copy of the mailbox. Nothing here can move money, so a red
does not risk capital. It risks a lost note.

## How the code reaches the live Worker

Main holds the code. One tree is the truth.

- `852a0a` adds the device header, the crash guard, the phone push and the log.
- `b13e9d` freezes the `pushed` field in `contract.json`.
- `e90b6d` brings the test and `README.md` up to that code.
- `7c7c5b` removes the old change file.

To deploy, on vdizzle, inside `relay-worker/`:

```
git pull
node test/fake-kv.test.mjs && node test/regression.test.mjs && node test/components.test.mjs
npx wrangler deploy
```

A red check means no deploy (R7). The three checks pass here on the same tree: 30
behaviour groups, 48 contract checks, 112 component checks.

## The one write test still open

The function is deployed and its token is set. A real write is not tested. Run the
script, which holds the project ref, the table and the columns:

```
sh scripts/write-test.sh
```

It needs `RELAY_TOKEN` in your shell, the same value as the Worker secret. It prints
the status and the answer. `{"ok":true,...,"written":1}` means the path works. A `422`
carries the reason from Postgres in `detail`. Each failure line is its own exit code,
2 to 7, and the script names what to fix.

## The five options

Reply with numbers, for example `1 3`, and I run what I can and hand back a command.

1. **Deploy the Worker.** Your box: three checks, then `npx wrangler deploy`.
2. **Set the push topic.** Send me a random topic, then `wrangler secret put`.
3. **Create the two tables.** Paste both SQL files in the SQL editor.
4. **Run the write test.** `sh scripts/write-test.sh`. It proves the path end to end.
5. **Choose the report sender.** By hand, a GitHub Action, or an email service.

## The mainnet gate

Do not call the relay "mainnet ready" until these five are true:

1. Both tests and the component check are green on a push, in the Actions tab.
2. `relay-agent` answers `200` to a test row with the token.
3. The two SQL files are run and `relay_policy_gaps` is empty.
4. The live Worker runs the code on main, and a phone note says `phone-a`.
5. A red alert reaches your phone, and a daily report reaches your inbox.

## What this sheet does not cover

- The keeper wallet, its key and its spending rules.
- The trading tables in Chronos, the Python part of the repo, the `canon/` cells.
