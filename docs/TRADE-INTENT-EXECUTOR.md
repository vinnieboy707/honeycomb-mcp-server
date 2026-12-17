# Trade intent executor — design

This document describes the missing piece that turns a passed council proposal
into a real trade. It covers the pure rule gate, the read-only preflight script,
and the main VP release loader. The executor, signer, key handling and send path
are not built.

The gate lives in `relay-worker/src/intent-gate.js` and its tests live in
`relay-worker/test/intent-gate.test.mjs`. It reads no network, no store and no
secret. It returns one decision and one reason. Nothing in this change moves
money.

## Coded rules

These are code constants, not prose settings. Nothing in an input can override
them.

```js
export const MIN_EDGE_BPS = 30;
export const MAX_TRADE_USD = 50;
export const VOTE_WINDOW_MS = 15 * 60 * 1000;
export const EXPECTED_CHAIN_ID = 8453;
export const MAIN_VP = "main-vp";
```

- `MIN_EDGE_BPS = 30` is the net edge floor in basis points. It matches
  `MIN_EDGE_BPS` 30 in `relay-worker/contract.json` and `relay-worker/TRADING.md`.
- `MAX_TRADE_USD = 50` is the notional cap in USD. It matches `MAX_TRADE_USD`
  50 in `relay-worker/contract.json` and `relay-worker/TRADING.md`.
- `VOTE_WINDOW_MS = 15 * 60 * 1000` is the 15-minute vote window, 900000 ms. It
  matches `DEFAULT_WINDOW_MINUTES = 15` in `honeycomb/council.py`. The quote
  must be taken inside this window of the decision.
- `EXPECTED_CHAIN_ID = 8453` is Base mainnet.
- `MAIN_VP = "main-vp"` is the issuer name required on the release.

`CONFIGURED_CHAIN` holds the checksummed token addresses. `tokenIn` and
`tokenOut` must match one of them exactly, including letter case:

| Token | Checksummed address |
| --- | --- |
| `cbBTC` | `0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf` |
| `cbZEC` | `0xB2000000000000000000008501b13360000cb2EC` |
| `USDC` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| `WETH` | `0x4200000000000000000000000000000000000006` |

## What the gate takes

All times are epoch milliseconds. The future executor must read these records
and adapt them to this shape. The gate does not query Supabase or chain data.

```js
{
  now: 1765500000000,
  proposal: { id: 42, kind: "trade", state: "passed", decidedAt: 1765499700000 },
  quote: {
    takenAt: 1765499460000,
    source: "quoter-preflight",
    outUsd: 46.0,
    poolFeesUsd: 0.45,
    slippageUsd: 0.1,
    revertReserveUsd: 0.02,
    gasUsd: 0.02,
    networkFeeUsd: 0.002
  },
  intent: {
    chainId: 8453,
    notionalUsd: 45,
    tokenIn: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
    tokenOut: "0xB2000000000000000000008501b13360000cb2EC"
  },
  mainVpRelease: {
    proposalId: 42,
    issuedBy: "main-vp",
    expiresAt: 1765500600000
  }
}
```

The quote record must record both `takenAt` and `source`. A pass answer copies
them into `result.quote` so the decision keeps its evidence.

The gate release shape is exactly `{ proposalId, issuedBy, expiresAt }`. It has
no signature or hash field.

## The gate rules, in order

The gate stops at the first failure and returns exactly one reason.

| Rule | Check | Refusal code |
| --- | --- | --- |
| (a) Vote | `proposal.kind` is `trade`, `proposal.state` is `passed`, and the proposal id is present | `NO_VOTE` |
| (b) Quote | `quote.takenAt` and `quote.source` are present; the decision and quote are not in the future; the decision, quote age, and quote-to-decision gap are each at most `VOTE_WINDOW_MS` (15 minutes) | `MISSING_VALUE` for a missing field, `STALE_QUOTE` for a stale or future time |
| (c) Net edge | all quote costs are present and not negative; `netEdgeBps` after all fees and the network fee is at least `MIN_EDGE_BPS` 30 | `MISSING_VALUE` for a bad cost, `EDGE_FLOOR` below 30 bps |
| (d) Cap | notional is above $0 and at most `MAX_TRADE_USD` 50 | `AMOUNT_CAP` above $50 |
| (e) Release | `mainVpRelease` is present, `issuedBy` is `main-vp`, `proposalId` matches the proposal, and `expiresAt` is later than `now` | `NO_RELEASE` when missing or wrong, `RELEASE_EXPIRED` at or after expiry |
| (f) Chain and tokens | `intent.chainId` is 8453; `tokenIn` and `tokenOut` match configured checksummed addresses exactly | `CHAIN_ID` or `CHECKSUM` |
| (g) Loud refusal | `formatIntentDecision` returns one non-empty line, `REFUSE <CODE>: <one reason>`; it never prints zero or an empty string | fallback `MISSING_VALUE` if the result itself is empty |

### Net edge formula

All costs are subtracted before the floor is checked. The network fee is not
optional and is never left out.

```text
totalCostsUsd = poolFeesUsd + slippageUsd + revertReserveUsd + gasUsd + networkFeeUsd
netUsd        = outUsd - notionalUsd - totalCostsUsd
netEdgeBps    = (netUsd / notionalUsd) * 10000
```

The trade passes rule (c) only when `netEdgeBps >= MIN_EDGE_BPS` (30 bps). A
missing, non-numeric or negative cost is a refusal, not zero.

### Refusal output

Every refusal is one line. It names the code and the one reason that failed.
The helper `printIntentDecision(result, log)` calls the given log function
with that line and returns it. A caller must log it at warning level and must
never swallow it or replace it with a blank or zero value.

```text
REFUSE STALE_QUOTE: quote is 1020000 ms old, above VOTE_WINDOW_MS 900000 ms
REFUSE EDGE_FLOOR: net edge 1.78 bps after $0.592 costs is below MIN_EDGE_BPS 30
```

## Where this sits in the executor

1. The council closes a trade proposal with state `passed`.
2. The main VP writes a release bound to that proposal id and an expiry.
3. The executor reads the proposal, release, intent and a fresh quote. The
   read-only loader in `scripts/main-vp-release.mjs` checks the release source,
   shape, chain, route and expiry.
4. The executor calls `evaluateIntent(input)`. A `REFUSE` stops the path: no
   transaction is built, signed or sent.
5. On `PASS`, the future signer still runs its own bank-level checks at the
   signing boundary: chain id, checksums, amount, destination, balance, gas,
   nonce, simulation and caps. This gate is necessary, not sufficient.
6. Every later send needs a fresh quote inside the same 15-minute window and a
   new main VP release for the same proposal. A passed vote is permission, not
   an order.

This gate is not wired into the Worker and has no route, cron, KV key, key,
signer or send path. The executor still needs its own service, reviewed key
store, dry-run default and Chenzo's approval for each send.

## Main VP release loader

`scripts/main-vp-release.mjs` is a read-only loader. It reads one release record
from a local JSON file or from an environment variable holding JSON. It has no
key, signer, send path, network call or Supabase write. Its test is
`relay-worker/test/main-vp-release.test.mjs`.

### Release record format

The stored release record adds `chain` and `route` to the gate shape so the
loader can refuse a release for another target. On success the loader returns
only the three gate fields.

```json
{
  "proposalId": 42,
  "issuedBy": "main-vp",
  "expiresAt": 1765500600000,
  "chain": "base",
  "route": "cbBTC>cbZEC"
}
```

| Field | Rule |
| --- | --- |
| `proposalId` | Positive integer. The gate also checks that it matches the council proposal id. |
| `issuedBy` | Exact string `"main-vp"`. |
| `expiresAt` | Epoch milliseconds above 0, and later than the current time when loaded. |
| `chain` | `"base"` (or `8453`), and it must match the intent chain. |
| `route` | Exact route string from the intent row, such as `cbBTC>cbZEC`. |

The record has no other fields. An unexpected field, including a `signature` or
hash field, is refused as malformed rather than silently ignored. The current
gate release shape has no signed or hashed value to verify, so this loader adds
no signature scheme and no key.

### Source options in plain words

| Source | Where the release comes from | Who creates it | How it expires | Trade-offs |
| --- | --- | --- | --- | --- |
| File path: `MAIN_VP_RELEASE_FILE` | A JSON file chosen by the operator, outside the repo, for example on the machine that runs the preflight | The main VP, or Chenzo acting for the main VP, writes one file for one passed proposal | The file's `expiresAt` is compared with the current time on every load; at or after that time the loader refuses `RELEASE_EXPIRED` | Easy to inspect and replace. Must not be committed. File permissions are the trust boundary. A stale file is safe only because its expiry is enforced. |
| Env JSON: `MAIN_VP_RELEASE_JSON` | The text of the same JSON record in an environment variable | The main VP, or Chenzo, sets it for one run from a secret store or shell | Same `expiresAt` check against the current time on every load | Good for one-shot runs. A long-lived shell or service environment can hold an old value until expiry, and shell history or process inspection may expose the text. |

Not built: a release creator service, a Supabase release table or read path, a
signed release, and a key store. The world where the main VP signs a release
with a key and the loader verifies the signature needs its own design and
review.

### Recommendation

Start with `MAIN_VP_RELEASE_FILE`. The main VP, or Chenzo acting for the main VP,
writes one file for one passed proposal and one route. Keep the file outside the
repo with mode `600`, delete or replace it after use, and never reuse it across
proposals. Set `expiresAt` to no more than 15 minutes after issue, the same
length as `VOTE_WINDOW_MS`, and preferably 5 minutes. Use
`MAIN_VP_RELEASE_JSON` only for a single short run where a file is awkward.

Do not treat this file as a signature. Today the trust boundary is who can
write the file or set the environment variable. A signed release with a created
and verified content hash is a later change, not part of this loader.

### Loader refusal codes

| Code | When it refuses |
| --- | --- |
| `NO_RELEASE_SOURCE` | Neither `MAIN_VP_RELEASE_FILE` nor `MAIN_VP_RELEASE_JSON` is set. |
| `RELEASE_SOURCE_CONFLICT` | Both source variables are set at once. |
| `RELEASE_MISSING` | The configured file path does not exist. |
| `RELEASE_MALFORMED` | The file cannot be read or is not valid JSON; the value is not a JSON object; a field is missing, extra or the wrong type or value; the issuer is not `main-vp`. |
| `RELEASE_WRONG_CHAIN` | The release chain is not Base or does not match the intent chain. |
| `RELEASE_WRONG_ROUTE` | The release route does not match the intent route. |
| `RELEASE_EXPIRED` | `expiresAt` is at or before the current time. |
| `MISSING_VALUE` | The loader was given an invalid current time. |

Each refusal is one `REFUSE <CODE>: <reason>` line with exit 1.

## Read-only preflight script

`scripts/intent-preflight.mjs` is the read-only bridge from the real ledger to the
pure gate. It runs from the repo root:

```sh
SUPABASE_URL=<url> SUPABASE_SERVICE_KEY=<service-key> MAIN_VP_RELEASE_FILE=/path/to/release.json node scripts/intent-preflight.mjs
SUPABASE_URL=<url> SUPABASE_SERVICE_KEY=<service-key> MAIN_VP_RELEASE_JSON='<record>' node scripts/intent-preflight.mjs
node scripts/intent-preflight.mjs --fixture relay-worker/test/fixtures/intent-preflight/pass.json
```

In real mode it reads the newest `public.chain_trade_intents` row ordered by
`written_at desc`, then its `public.council_proposals` row by `proposal_id`, using
HTTPS GET requests only. It never writes to Supabase, never signs and never sends.
It maps `proposal.closed_at` to `proposal.decidedAt`; a missing time stays missing and
the gate refuses `MISSING_VALUE`.

For the fresh-quote rule it calls `runPreflight()` from
`relay-worker/scripts/quoter-preflight.mjs` on every run. It does not read
`price_at_proposal` or `candle_ts` from the intent row. The router quote already
includes the pool fee, so the preflight adds `poolFeesUsd` back once to `outUsd` and
passes `poolFeesUsd`, `slippageUsd`, `revertReserveUsd` (`revertUsd`), `gasUsd`, and
`networkFeeUsd` (`l1Usd`) to the gate. The net edge matches the quoter preflight and
no fee is counted twice. The quote timestamp is recorded at run time and the source is
`quoter-preflight`. If the quote read throws or returns an invalid or non-positive
number, the script prints `FAILED quote read failed: <reason>` and exits 1, never zero.

Real mode also calls `loadMainVpRelease()` from `scripts/main-vp-release.mjs` with
the intent chain, intent route and gate time. If the loader refuses and the gate
reaches rule (e), the script prints the loader's one `REFUSE <CODE>: <reason>`
line. If an earlier rule fails, such as `NO_VOTE` or `STALE_QUOTE`, that earlier
refusal still wins so the gate rule order does not change. A fixture may hold
`intent`, `proposal`, `mainVpRelease`, an optional fixed `quote`, and an optional
fixed `now` for tests. If a fixture has no quote, the script still calls the live
quote function at run time. Fixture mode uses its embedded `mainVpRelease` and does
not read the environment release source.

Output is one of:

- `PASS ...` with an `inputs:` JSON block holding every gate input, exit 0;
- one `REFUSE <CODE>: <one reason>` line, exit 1;
- `FAILED <reason>`, exit 1, with the service key redacted if a response echoes it.

## Preflight tests and red proof

`node relay-worker/test/intent-preflight.test.mjs` uses fixture files for every refusal
code and one pass, plus a fake GET-only Supabase fetch and a fake live quote function.
It passed `23 pass, 0 fail`.

The red proof ran the script on fixtures and then broke one gate constant at a time:

- With the coded rules, the stale-quote fixture printed
  `REFUSE STALE_QUOTE: quote is 960000 ms old, above VOTE_WINDOW_MS 900000 ms` and
  exited 1. With `VOTE_WINDOW_MS` set to one hour the same fixture printed `PASS` and
  exited 0, and the test file gave `21 pass, 2 fail`, exit 1. Restored: `23 pass, 0 fail`.
- With the coded rules, the edge-floor fixture printed
  `REFUSE EDGE_FLOOR: net edge 10.00 bps after $0.592 costs is below MIN_EDGE_BPS 30`
  and exited 1. With `MIN_EDGE_BPS` set to zero the same fixture printed `PASS` and
  exited 0, and the test file gave `22 pass, 1 fail`, exit 1. Restored: `23 pass, 0 fail`.

The source is restored after each mutation and the full gate passes.

`node relay-worker/test/main-vp-release.test.mjs` covers one pass, every loader
refusal, the real preflight path, and a source guard that forbids network, file
writes, signing, keys and send text. It passed `21 pass, 0 fail`.

The loader red proof ran the same test against one broken rule at a time:

- With the expiry check disabled, the expired and at-expiry checks failed and the
  test gave `19 pass, 2 fail`, exit 1. Restored: `21 pass, 0 fail`.
- With the route match check disabled, the wrong-route check failed and the test
  gave `20 pass, 1 fail`, exit 1. Restored: `21 pass, 0 fail`.

## Refusal tests

`node test/intent-gate.test.mjs` covers every refusal path and the one pass
path. `node test/intent-preflight.test.mjs` covers the same codes through fixture
rows and the read-only script. `node test/main-vp-release.test.mjs` covers the
release loader and its use by the real preflight path:

- proposal missing, open, blocked, vetoed, expired, wrong kind, or missing id;
- quote missing, missing timestamp, missing source, stale by more than 15
  minutes, future timestamp, decision older than 15 minutes, future decision;
- net edge below 30 bps, network fee pushing the edge below 30 bps, missing or
  negative cost, missing output, zero notional;
- notional above the $50 cap;
- missing release, wrong issuer, wrong proposal id, missing expiry, expired
  release;
- wrong chain id, lowercase token checksum, changed checksum, missing token;
- missing gate time, blank refusal formatting, and one-line printed refusal;
- no release source, conflicting sources, missing release file, malformed JSON,
  non-object release, missing or extra field, wrong issuer, wrong chain, wrong
  route, expiry at or before now, and an earlier gate refusal winning over a
  missing release source.

## Red proof

The gate must fail when the 15-minute window or the 30 bps floor is broken.
The proof mutates one constant, runs the test and expects a red result, then
restores the constant and reruns green.

- Set `VOTE_WINDOW_MS` to one hour: the test gave `41 pass, 3 fail`, exit 1.
  The failing checks included
  `FAIL refuse: a quote older than the 15-minute window is STALE_QUOTE` and
  `FAIL refuse: a decision older than the 15-minute vote window is STALE_QUOTE`,
  because the gate passed an old quote and an old decision. Restored: `44 pass, 0 fail`.
- Set `MIN_EDGE_BPS` to zero: the test gave `41 pass, 3 fail`, exit 1. The
  failing checks included
  `FAIL refuse: net edge below MIN_EDGE_BPS 30 is EDGE_FLOOR` and
  `FAIL refuse: the network fee is subtracted before the edge floor`, because the
  gate passed a trade below 30 bps. Restored: `44 pass, 0 fail`.

The source is restored after each mutation and the full gate passes.

## What is not built

- No executor process, no signer, no private key, no wallet and no send path.
- No Supabase write and no KV write. The preflight reads Supabase and a live quote;
  the release loader reads a local JSON file or env JSON.
- No route or cron calls this gate yet.
- No signed release, signed or hashed content check, release creator service, or
  Supabase release table read exists. The current release shape has no signature
  or hash field.
- No live trade has been built, signed or sent. No money moved.
- Wiring the gate to a signer needs a separate reviewed change and Chenzo's
  approval for each live send.

## How to check this file

```sh
node relay-worker/test/intent-gate.test.mjs
node relay-worker/test/intent-preflight.test.mjs
node relay-worker/test/main-vp-release.test.mjs
sh relay-worker/scripts/gate.sh
```
