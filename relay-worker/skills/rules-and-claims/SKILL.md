---
name: rules-and-claims
description: 'Hold the rule layer of the relay: the frozen contract, the claim rule, the failure format and the money boundary. Use when you change a frozen route, constant, cron, cap or forbidden text, when the contract check fails, before you write "works", "live", "fixed" or any number, or when the words trade, signer, key, wallet or cap appear. Use when a rule needs its enforcement path.'
---

# Rules and claims

Three rules live here because they share one file set: `POLICY.md`, `contract.json`
and the two checks that read them.

## The claim rule (R11)

**A claim has a check or a label.** A statement about what the code does is either held
by a named check, or listed under "What is not enforced yet", or marked NO in the gate
table. A claim with neither is a lie, however small.

Before you write a sentence:

1. Name the behaviour the sentence claims.
2. Name the check that proves it: `fake-kv:section 39`, `regression:const:pick_key`,
   the dry run, or an HTTP probe with its status code.
3. If no check exists, say it in the same sentence: "it builds, but I did not run it".

Words that need a check: "works", "fixed", "live", "safe", "idempotent", "atomic", and
any number. A build, a dry run or a mock is not the live system. Say which one you saw.

## The failure format

Every red check prints four lines. Copy the shape for every new one:

```
FAIL const:pick_key
     WHY  The code no longer holds: const PICK_KEY = "pick:last"
     FIX  Put this exact text back: const PICK_KEY = "pick:last"
     ALT  Change contract.json in the same commit, write the reason in the commit message, and add a line to README.md.
     DOC  https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md#endpoints
```

WHY says what broke and what it costs. FIX says how to put it back. ALT says how to
change the rule on purpose, or that a safety limit has no alternative. DOC is the page
to read first.

## The frozen contract

`contract.json` holds endpoints, constants, forbidden texts, the trading row, the check
list and the wrangler block. `test/regression.test.mjs` reads it with the code, the
toml and the docs, and fails when one fact stops being true.

A change to a frozen fact is five edits: the code, the `text` in the contract, the
`README.md` line, the reason in the commit message, and 0 fail in the check. A silent
change is a regression (R6). Prefer a `text` that is one line of code, so the match is
exact.

The `wrangler` block must match `wrangler.toml`: bindings, three crons, secret name.
The check fails on a drift in either file.

## The money boundary (R12)

**The relay records. It never moves money.** Three parts: Watcher (built, no key),
Quoter service (not built, no key; a read-only preflight script exists with no key and
no send path), Signer (not built, holds a key, never in this folder).

Banned in this folder: `eth_sendRawTransaction`, `signTransaction`,
`eth_signTransaction`, `PRIVATE KEY`, `new Wallet(`, `service_role`. Do not rename a
call to get around the match. The trading check fails by name.

The nine caps are numbers in the contract, never a config override and never a default
in code: `MIN_EDGE_BPS` 30, `SLIPPAGE_BPS` 30, `MAX_GAS_GWEI` 0.05, `MAX_TRADE_USD` 50,
`MAX_TRADE_USD_CEILING` 1000, `MAX_DAY_LOSS_PCT` 2, `COOLDOWN_AFTER_REVERT_MS` 60000,
`MIN_POOL_LIQUIDITY_USD` 100000, `ALLOWED_ROUTERS_MAX` 3.

Never use `guaranteed`, `risk-free` or `always profitable`. They are in `claim_words`.

No always-on quoter service, no signer, no key, no transaction built, signed or sent.
Say this plainly. The read-only preflight script is allowed and has no send path.
For the wider safety rules of this account, the hub is the account skill
`money-safe-coding`; this skill is the relay's local line, not a copy of it.

## If a task asks for a trade

Answer with the boundary, then offer the safe part: a read, a quote from a public
source, a cost model, a check. A quoter that holds no key is allowed. A signer is not.
