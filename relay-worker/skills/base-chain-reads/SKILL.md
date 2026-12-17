---
name: base-chain-reads
description: Read Base chain data from the Worker with the right host, chunk size, selector and decode. Use when adding an RPC call, a log scan, a balance read, an eth_call, a block lookup or a price, when eth_getLogs fails, when a host refuses a method, or when a number must come from the chain and not from an oracle. Use it even when the user only says "read the pool" or "check the balance".
---

# Base chain reads

The Worker reads. It never signs, never sends and never holds a key.

## The hosts

`RPC_URLS` is `https://base-rpc.publicnode.com`, then `https://mainnet.base.org`.
`rpc()` tries each host in order, logs each failed host as `RPC host failed: <reason>`,
and throws one error that names the method and every failed host with its reason. Do
not add a host without a reason: every host is a trust choice.

Known behavior:

- `mainnet.base.org` answers `-32011` for `eth_getLogs`. A log scan must not depend on
  it. For a probe from a laptop, use `base-rpc.publicnode.com`.
- GeckoTerminal rate-limits a cloud VM with `429`. A probe that hits `429` proves
  nothing about the Worker; say so instead of reporting a failure.
- Dexscreener search and GeckoTerminal pools are public sources with no key. A failed
  Dexscreener pick becomes a `pick` error line. A failed GeckoTerminal lookup is
  recorded in `refused` and appears in a `none` line when no pick passes. A failed
  pool read is a `warn` line, never a silent zero. A non-list `eth_getLogs` answer is
  an error, never an empty list.

## The shapes

- `eth_getLogs` takes a block range. Keep the range small: `CHUNK_BLOCKS` 2000 for the
  daily scan, `CANDLE_CHUNK_BLOCKS` 6000 for a candle, at most 6 chunks a run.
  A wider window is cut, and the note says `range cut`.
- `eth_getBlockByNumber` gives `{number, timestamp}`. `blockNear` uses it to find a
  block near a second, learns the block rate from the chain and throws after 4 tries.
- `eth_call` with `0x313ce567` gives `decimals()`, `0xddca3f43` gives `fee()`,
  `0x0dfe1681` gives `token0()`, `0xd21220a7` gives `token1()`.
- An address is the last 20 bytes of a 32 byte word: `"0x" + word.slice(-40)`.
- A `Swap` amount is `int256`. `signedWord` turns the two's complement into a
  magnitude. A raw `BigInt` on that word gives a huge wrong number.
- The price is `sqrtPriceX96`, never a USD quote. `priceScaled` puts the decimals on
  the right side and turns the ratio over when USDC is token0.

## The rules

- No invented number (POLICY R9). A balance, a count or a price comes from a call whose
  result you can name. A USD value needs token decimals and an oracle, so the relay
  prints none.
- Every call is counted by the meter, so the note can say `calls N`. One run must stay
  under 50 subrequests on the free plan.
- A failed call names the step: `keeper check failed at <step> (block N): <reason>`.
- A partial scan says it is partial: `scan incomplete: N chunks failed`, names the
  last failed chunk reason, and logs `liquidation chunk failed: blocks X-Y: <reason>`.
- A hardware wallet, a key or a signer in this folder is a POLICY R3 violation. Refuse.

## When you add a read

Add the call to the fake RPC in `test/fake-kv.test.mjs` and a check for the good case
and the failure case. Then run `node test/fake-kv.test.mjs`. A read with no failure
check is half a read. See `skills/test-harness/SKILL.md`.
