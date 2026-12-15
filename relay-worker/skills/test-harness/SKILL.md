---
name: test-harness
description: Add or fix a check in the relay test folder with the fake KV, the fake AI and the fake RPC. Use when a new route, cron, key or failure branch has no test, when a check fails, when a check passes for the wrong reason, or when someone asks how the tests work. Use when you need to prove behaviour without a Cloudflare account or a network.
---

# Test harness

Five files, no dependency, no network, no account. A check is the only proof a reviewer
accepts (see `skills/rules-and-claims/SKILL.md`).

| File | Reads | Answers |
| --- | --- | --- |
| `test/fake-kv.test.mjs` | `src/index.js` | does the Worker behave? |
| `test/regression.test.mjs` | `contract.json`, the code, `wrangler.toml`, `README.md` | did a frozen fact drift? |
| `test/components.test.mjs` | `COMPONENTS.md` | does every part name its failure? |
| `test/trading.test.mjs` | `TRADING.md`, the contract, the code | is the money line intact? |
| `test/relay-agent.test.mjs` | the relay-agent function, `src/index.js` | does the project loop write the right row, and never block? |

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
- The gate runs six checks in this order: behaviour, contract, components, trading,
  skills, project loop. See `skills/ship-it/SKILL.md`.
- Run one file while you work: `node test/fake-kv.test.mjs`. Read the exit code.
