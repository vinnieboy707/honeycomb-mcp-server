---
name: test-harness
description: Add or fix a check in the relay test folder with the fake KV, the fake AI and the fake RPC. Use when a new route, cron, key or failure branch has no test, when a check fails, when a check passes for the wrong reason, or when someone asks how the tests work. Use when you need to prove behaviour without a Cloudflare account or a network.
---

# Test harness

No dependency, no network, no account. A check is the only proof a reviewer accepts
(see `skills/rules-and-claims/SKILL.md`).

| File | Reads | Answers |
| --- | --- | --- |
| `test/fake-kv.test.mjs` | `src/core.js` through `src/index.js` | does the Worker behave? |
| `test/keeper.test.mjs` | `src/index.js` | do keeper auth, HMAC, dedupe, retry, history, replay, and pause hold? |
| `test/relay-agent.test.mjs` | `supabase/functions/relay-agent/index.ts`, `src/index.js`, a fake `loop_event_write` door | does the edge function hold its token and allowlist, and does the project loop write the right row and never block? |
| `test/regression.test.mjs` | `contract.json`, `src/index.js`, `src/core.js`, `wrangler.toml`, `README.md` | did a frozen fact drift? |
| `test/components.test.mjs` | `COMPONENTS.md` and `docs/COMPONENTS.md` | does every part name its failure and every route appear? |
| `test/trading.test.mjs` | `TRADING.md`, the contract, both Worker source files | is the money line intact? |
| `test/docs.test.mjs` | README, live-vs-main, PROOFS, MAINNET, COMPONENTS, gate.sh, `wrangler.toml`, both Worker source files | does every route, cron, KV key, config value, read time, deploy command, and proof commit match the code, does the gate run every test file, and does any catch or array fallback hide a failure? |
| `test/quoter-preflight.test.mjs` | `scripts/quoter-preflight.mjs` and `contract.json` | does the read-only quote decision pass and refuse correctly? |
| `test/intent-gate.test.mjs` | `src/intent-gate.js`, `contract.json`, `TRADING.md`, `honeycomb/council.py` | does the pure trade-intent gate pass and refuse every rule? |
| `test/intent-preflight.test.mjs` | `../scripts/intent-preflight.mjs`, the fixtures, and a GET-only fake Supabase | does the read-only preflight pass, refuse each rule, and fail closed? |
| `test/main-vp-release.test.mjs` | `../scripts/main-vp-release.mjs`, its fixtures, and the real preflight path | does the main VP release loader pass one record and refuse each release case? |

## How the fake world is built

- `FakeKV` is a `Map` with `put`, `get` and `list`. It answers **3 keys per page**, so a
  Worker that reads one page fails. `throwOnGet` makes the next `get` throw, which is how
  the 500 guard is tested.
- `fakeAI` records every call in `aiCalls` and throws when the prompt is `explode`, so
  the 502 path and the token scrub are tested without a model.
- The Worker is loaded from source with a `data:text/javascript;base64` import, so no
  `package.json` and no build step is needed.
- `fetch` is replaced per section for the RPC hosts and for the ntfy push. Each fake
  answers the method the section needs and records the call.
- `Date.now` is replaced by a counter, so two messages never share a millisecond and
  order is known.
- The loop check loads the real function with `module.stripTypeScriptTypes` (Node 22.13
  or newer) and a small `Deno` stand-in that hands over the handler and three env values.
  Its one fake is the database door: a real HTTP server on 127.0.0.1 that answers
  `POST /rest/v1/rpc/loop_event_write` the way the hub's SQL function does. The Worker's
  call to the function goes to the real handler, so only the last hop is a stand-in.
  Pass a `ctx` with `waitUntil` that collects the promises, then await them before you
  look at the door. A fake must name its real counterpart and the live proof (the `curl`
  in README.md, "Project loop").
- `call(path, options)` returns `{status, body, type}`. `post(path, body)` sends the
  bearer token and a JSON body.

## Write a check

```js
check('a rerun of one hour writes no second row', countKeys() === before, 'keys ' + before + ' -> ' + countKeys());
```

- One idea per check. The name is a sentence a reader can judge.
- The third argument is the evidence. Print the value, always.
- Test the failure, not only the happy path. A route with no 401 check is not done.
- A check that cannot fail is not a check. Break the code once and see it go red.

## The rules

- Never weaken an assertion to make a deploy pass. Fix the cause.
- A new frozen fact goes into `contract.json` and a new row into `COMPONENTS.md` in the
  same commit, or the other two files fail.
- A new route, cron, KV key, or config value also goes into `README.md`,
  `docs/RELAY-LIVE-VS-MAIN.md`, and `docs/COMPONENTS.md`, or `test/docs.test.mjs` fails.
- The gate runs twelve checks in this order after the syntax pass: behaviour, keeper,
  relay-agent, contract, components, trading, docs, quoter preflight, intent gate,
  skills, intent preflight, main VP release loader. See `skills/ship-it/SKILL.md`.
- Run one file while you work: `node test/fake-kv.test.mjs`. Read the exit code.
