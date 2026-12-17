# Skills for the relay

Six working rules for the hard parts of `relay-worker`. Each one is a `SKILL.md` with a
name and a description. An agent reads the description, sees the area it is about to
touch, and loads that skill first.

The rule: **read the skill for the area before you edit that area.** A skill is not a
tutorial. It is the trap list, the exact constants and the check to run.

One area, one skill. Two skills that cover the same ground are two answers to one
question, and the reader picks the wrong one.

| Skill | It triggers on | It guards |
| --- | --- | --- |
| `candle-pipeline` | a missing or wrong candle, the hourly run | `candleRun`, `hunterPicks`, `poolCandle`, `/candles` |
| `worker-runtime` | a route, a token check, a KV key or a TTL | `route`, the `fetch` guard, `env.RELAY` |
| `base-chain-reads` | an RPC call, a log scan, a block, a price | `rpc`, `blockNear`, `ethCall`, `priceScaled` |
| `ship-it` | a deploy, a red check, a cron, a push | the gate, `wrangler.toml`, `main` |
| `rules-and-claims` | a frozen fact, a status line, a cap or a key word | `contract.json`, `POLICY.md` |
| `test-harness` | a new check, a failing check | `test/` |

## The shape

```
skills/
├── README.md          this table
├── check.mjs          the check for this folder
└── <name>/
    └── SKILL.md       the skill
```

## The gate

`node skills/check.mjs` is the ninth check of the deploy gate, in `scripts/gate.sh`. It
fails when a skill has no folder name match, no description, no trigger word, a body
over 300 lines, a path that does not exist, or no row in this table. The same rule as
the rest of the folder: a claim has a check, or it is labelled (POLICY R11).

No skill here holds a key, signs or sends. A skill that asks for one is not allowed in
this folder (POLICY R3, R12).
