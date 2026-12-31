// PURPOSE: Hourly candle pipeline. Imported by core.js.
// Hourly candle pipeline. Imported by core.js.
import {
  BLOCK_SECONDS,
  CANDLE_CHUNK_BLOCKS,
  CANDLE_MAX_CHUNKS,
  CANDLE_MAX_POOLS,
  CANDLE_PREFIX,
  CANDLE_TTL,
  HOUR_SECONDS,
  HUNTER_MIN_LIQUIDITY,
  HUNTER_MIN_VOLUME,
  HUNTER_POOLS,
  HUNTER_QUERY,
  HUNTER_SEARCH,
  OUTBOUND_TIMEOUT_MS,
  PICK_KEY,
  PICK_TTL,
  POOL_META_PREFIX,
  POOL_META_TTL,
  SELECTOR_DECIMALS,
  SELECTOR_FEE,
  SELECTOR_TOKEN0,
  SELECTOR_TOKEN1,
  SWAP_TOPIC,
  USDC_BASE,
  addNote,
} from "./core-base.js";

import {
  hostOf,
  rpc,
} from "./core-keeper.js";
import { reportError } from "./report.js";
/* --------------------------------------------------------------- candles */

// The candle run reads only. It asks for a block, then for the Swap events of the
// last full hour. Every number below is computed from the log data, none is made up.

function wordAt(data, index) {
  const text = String(data || "");
  const start = 2 + index * 64;
  if (text.length < start + 64) return "";
  return text.slice(start, start + 64);
}

// A 32 byte word as a signed number. amount0 and amount1 are int256.
function signedWord(word) {
  let v = BigInt("0x" + word);
  if (v >= 1n << 255n) v = v - (1n << 256n);
  return v < 0n ? -v : v;
}

// The quote per base with 6 decimals, from the pool price after a swap.
// token1 per token0 (raw) = (sqrtPriceX96 / 2^96)^2, and the human price adds
// 10^(decimals0 - decimals1). When the quote is token0 the human price is turned
// over, so the square root moves to the other side of the division.
function priceScaled(sqrtWord, pool) {
  const s = BigInt("0x" + sqrtWord);
  const scale = 10n ** BigInt(pool.baseDecimals + 6 - pool.quoteDecimals);
  if (pool.quoteIsToken0) return ((1n << 192n) * scale) / (s * s);
  return (s * s * scale) / (1n << 192n);
}

function round6(value) {
  return Math.round(value * 1000000) / 1000000;
}

function isoHour(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 19) + "Z";
}

// Count one RPC call, so the note can say how many it took.
async function rpcCounted(meter, method, params, env) {
  meter.calls = meter.calls + 1;
  return rpc(method, params, env);
}

// The block number near a time. The chain gives the block rate: Base is faster
// than the first guess, so every fetched block corrects the step. If no block
// lands within 2 seconds after four tries, it throws: a candle must never carry
// the wrong hour.
async function blockNear(targetTs, headNumber, headTs, meter, env) {
  let guess = headNumber;
  let rate = BLOCK_SECONDS;
  let best = guess;
  let bestDiff = Infinity;
  for (let i = 0; i < 4; i = i + 1) {
    const block = await rpcCounted(meter, "eth_getBlockByNumber", ["0x" + guess.toString(16), false], env);
    const ts = Number(BigInt(block.timestamp));
    const diff = ts - targetTs;
    if (Math.abs(diff) < bestDiff) {
      best = guess;
      bestDiff = Math.abs(diff);
    }
    if (bestDiff <= 2) return best;
    if (guess !== headNumber) {
      const span = Math.abs(headTs - ts);
      const count = Math.abs(headNumber - guess);
      if (span > 0 && count > 0) rate = span / count;
    }
    const step = Math.round(diff / rate);
    if (step === 0) break;
    const next = Math.max(0, Math.min(headNumber, guess - step));
    if (next === guess) break;
    guess = next;
  }
  if (bestDiff <= 2) return best;
  throw new Error("no block within 2 seconds of " + isoHour(targetTs) + " (last guess " + best + ", " + bestDiff + " seconds off)");
}

// One read of a public HTTP source, counted like an RPC call so the note can say
// how many calls the run took.
async function httpJson(meter, url, env) {
  meter.calls = meter.calls + 1;
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "honeycomb-relay/1.0 (read only)" },
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " from " + hostOf(url, env));
  try {
    return await res.json();
  } catch (error) {
    await reportError(error, { env: env, route: "httpJson", source: "src/core-candles.js:121" });
    throw new Error("bad JSON from " + hostOf(url, env));
  }
}

async function ethCall(meter, to, data, env) {
  return rpcCounted(meter, "eth_call", [{ to: to, data: data }, "latest"], env);
}

// The pools the hunter would pick now, in its order. Every rule and every floor
// comes from honeycomb/hunt.py; see the comment above CANDLE_CRON.
async function hunterPicks(meter, env) {
  const answer = await httpJson(meter, HUNTER_SEARCH + encodeURIComponent(HUNTER_QUERY), env);
  const best = new Map();
  if (!answer || !Array.isArray(answer.pairs)) throw new Error("Dexscreener answer had no pairs list");
  const pairs = answer.pairs;
  for (let i = 0; i < pairs.length; i = i + 1) {
    const pair = pairs[i] || {};
    if (String(pair.chainId || "").toLowerCase() !== "base") continue;
    const token = pair.baseToken || {};
    const address = String(token.address || "").toLowerCase();
    if (!address) continue;
    const liquidity = Number((pair.liquidity || {}).usd || 0);
    if (liquidity < HUNTER_MIN_LIQUIDITY) continue;
    const change = (pair.priceChange || {}).h24;
    if (change === undefined || change === null || !Number.isFinite(Number(change))) continue;
    const row = {
      token: address,
      symbol: String(token.symbol || ""),
      pair: String(pair.pairAddress || "").toLowerCase(),
      liquidity: liquidity,
      volume: Number((pair.volume || {}).h24 || 0),
      change: Number(change),
    };
    const seen = best.get(address);
    if (!seen || liquidity > seen.liquidity) best.set(address, row);
  }
  const ranked = Array.from(best.values()).sort(function (a, b) {
    return b.change - a.change;
  });
  const picks = [];
  const refused = [];
  for (let i = 0; i < ranked.length && picks.length < CANDLE_MAX_POOLS; i = i + 1) {
    const row = ranked[i];
    if (row.volume < HUNTER_MIN_VOLUME) {
      refused.push(row.symbol + ":thin_volume");
      continue;
    }
    let data;
    try {
      data = await httpJson(meter, HUNTER_POOLS + row.token + "/pools", env);
      if (!data || !Array.isArray(data.data)) throw new Error("answer had no pools list");
    } catch (error) {
      await reportError(error, { env: env, route: "hunterPicks", source: "src/core-candles.js:173" });
      const why = error && error.message ? error.message : String(error);
      console.log("GeckoTerminal pool lookup failed for " + row.symbol + ": " + why);
      refused.push(row.symbol + ":source_unavailable");
      continue;
    }
    const rows = [];
    const items = data.data;
    for (let j = 0; j < items.length; j = j + 1) {
      const item = items[j] || {};
      const attrs = item.attributes || {};
      if (!attrs.address) continue;
      const baseId = String(((((item.relationships || {}).base_token || {}).data) || {}).id || "");
      const base = baseId.split("_").pop().toLowerCase();
      if (base !== row.token) continue;
      rows.push({
        address: String(attrs.address).toLowerCase(),
        reserve: Number(attrs.reserve_in_usd || 0),
        name: String(attrs.name || ""),
      });
    }
    if (!rows.length) {
      refused.push(row.symbol + ":wrong_base_token");
      continue;
    }
    rows.sort(function (a, b) {
      return b.reserve - a.reserve;
    });
    const deepest = rows[0];
    if (deepest.address !== row.pair) {
      refused.push(row.symbol + ":not_deepest_pool");
      continue;
    }
    if (deepest.reserve < HUNTER_MIN_LIQUIDITY) {
      refused.push(row.symbol + ":thin_liquidity");
      continue;
    }
    picks.push({ address: deepest.address, token: row.token, symbol: row.symbol, pair: row.pair });
  }
  return { picks: picks, refused: refused };
}

// token0, token1, decimals and fee, read once per pool and kept for 90 days. A pool
// that does not answer is not a concentrated pool, and no row is written for it.
async function poolMeta(env, meter, pool) {
  const key = POOL_META_PREFIX + pool.address;
  const warnings = [];
  let raw = null;
  try {
    raw = await env.RELAY.get(key);
  } catch (error) {
    await reportError(error, { env: env, route: "poolMeta", source: "src/core-candles.js:223" });
    const why = "pool meta read failed, reading chain: " + key + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  if (raw !== null && raw !== undefined) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("cached pool meta is not an object");
      return { meta: parsed, warnings: warnings };
    } catch (error) {
      await reportError(error, { env: env, route: "poolMeta", source: "src/core-candles.js:233" });
      const why = "pool meta damaged, reading again: " + key + ": " + (error && error.message ? error.message : String(error));
      console.log(why);
      warnings.push(why);
    }
  }
  const t0 = String((await ethCall(meter, pool.address, SELECTOR_TOKEN0, env)) || "");
  const t1 = String((await ethCall(meter, pool.address, SELECTOR_TOKEN1, env)) || "");
  if (!t0 || !t1) throw new Error("the pool did not answer token0 and token1; not a concentrated pool");
  const token0 = "0x" + t0.slice(-40).toLowerCase();
  const token1 = "0x" + t1.slice(-40).toLowerCase();
  const in0 = token0 === USDC_BASE;
  const in1 = token1 === USDC_BASE;
  if (!in0 && !in1) throw new Error("USDC is not in the pool");
  const base = in0 ? token1 : token0;
  if (base !== pool.token) throw new Error("the pool base is " + base + ", not " + pool.token);
  const d0 = Number(BigInt(await ethCall(meter, token0, SELECTOR_DECIMALS, env)));
  const d1 = Number(BigInt(await ethCall(meter, token1, SELECTOR_DECIMALS, env)));
  let fee = null;
  try {
    fee = Number(BigInt(await ethCall(meter, pool.address, SELECTOR_FEE, env)));
  } catch (error) {
    await reportError(error, { env: env, route: "poolMeta", source: "src/core-candles.js:254" });
    fee = null;
    const why = "pool fee read failed: " + pool.address + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  const meta = {
    token0: token0,
    token1: token1,
    decimals0: d0,
    decimals1: d1,
    quoteIsToken0: in0,
    baseDecimals: in0 ? d1 : d0,
    quoteDecimals: in0 ? d0 : d1,
    fee: fee,
  };
  try {
    await env.RELAY.put(key, JSON.stringify(meta), { expirationTtl: POOL_META_TTL });
  } catch (error) {
    await reportError(error, { env: env, route: "poolMeta", source: "src/core-candles.js:272" });
    const why = "pool meta write failed: " + key + ": " + (error && error.message ? error.message : String(error));
    console.log(why);
    warnings.push(why);
  }
  return { meta: meta, warnings: warnings };
}

// The last good pick, kept so an outage does not leave a hole in the series.
// It is read only when a source fails, and its time goes into the line.
async function lastPick(env) {
  let raw;
  try {
    raw = await env.RELAY.get(PICK_KEY);
  } catch (error) {
    await reportError(error, { env: env, route: "lastPick", source: "src/core-candles.js:286" });
    const why = "pick:last read failed, no stored pick reused: " + (error && error.message ? error.message : String(error));
    console.log(why);
    return { box: null, error: why };
  }
  if (raw === null || raw === undefined) return { box: null, error: "" };
  let box;
  try {
    box = JSON.parse(raw);
  } catch (error) {
    await reportError(error, { env: env, route: "lastPick", source: "src/core-candles.js:295" });
    const why = "pick:last read failed, no stored pick reused: damaged stored pick: " + (error && error.message ? error.message : String(error));
    console.log(why);
    return { box: null, error: why };
  }
  if (!box || !Array.isArray(box.picks) || !box.picks.length) {
    const why = "pick:last read failed, no stored pick reused: stored pick is empty or damaged";
    console.log(why);
    return { box: null, error: why };
  }
  return { box: box, error: "" };
}

// One pool, one hour: open, high, low, close, volume and swap count.
// A failed chunk throws, so no half candle is ever stored.
async function poolCandle(meter, pool, fromBlock, toBlock, env) {
  let start = fromBlock;
  let cut = false;
  const chunks = Math.ceil((toBlock - fromBlock + 1) / CANDLE_CHUNK_BLOCKS);
  if (chunks > CANDLE_MAX_CHUNKS) {
    cut = true;
    start = toBlock - CANDLE_MAX_CHUNKS * CANDLE_CHUNK_BLOCKS + 1;
  }
  const logs = [];
  let calls = 0;
  for (let s = Math.max(0, start); s <= toBlock; s = s + CANDLE_CHUNK_BLOCKS) {
    const e = Math.min(s + CANDLE_CHUNK_BLOCKS - 1, toBlock);
    const list = await rpcCounted(meter, "eth_getLogs", [
      {
        address: pool.address,
        fromBlock: "0x" + s.toString(16),
        toBlock: "0x" + e.toString(16),
        topics: [SWAP_TOPIC],
      },
    ], env);
    calls = calls + 1;
    if (!Array.isArray(list)) throw new Error("eth_getLogs returned no log list for " + pool.address);
    for (let i = 0; i < list.length; i = i + 1) logs.push(list[i]);
  }
  logs.sort(function (a, b) {
    const x = Number(BigInt((a && a.blockNumber) || "0x0"));
    const y = Number(BigInt((b && b.blockNumber) || "0x0"));
    if (x !== y) return x - y;
    return Number(BigInt((a && a.logIndex) || "0x0")) - Number(BigInt((b && b.logIndex) || "0x0"));
  });

  let open = null;
  let high = null;
  let low = null;
  let close = null;
  let volume = 0n;
  let swaps = 0;
  let skipped = 0;
  for (let i = 0; i < logs.length; i = i + 1) {
    const data = String((logs[i] && logs[i].data) || "");
    const w0 = wordAt(data, 0);
    const w1 = wordAt(data, 1);
    const w2 = wordAt(data, 2);
    if (!w0 || !w1 || !w2) {
      skipped = skipped + 1;
      continue;
    }
    const price = Number(priceScaled(w2, pool)) / 1000000;
    if (!Number.isFinite(price) || price <= 0) {
      skipped = skipped + 1;
      continue;
    }
    swaps = swaps + 1;
    volume = volume + signedWord(pool.quoteIsToken0 ? w0 : w1);
    if (open === null) open = price;
    close = price;
    if (high === null || price > high) high = price;
    if (low === null || price < low) low = price;
  }
  if (skipped > 0) {
    console.log("candle swaps skipped: " + skipped + " log(s) had no usable data for " + pool.address);
  }

  return {
    calls: calls,
    cut: cut,
    swaps: swaps,
    skipped: skipped,
    candle: {
      pool: pool.id,
      poolAddress: pool.address,
      pair: pool.base + "/USDC",
      fee: pool.fee,
      unit: "USDC per " + pool.base,
      fromBlock: Math.max(0, start),
      toBlock: toBlock,
      open: open === null ? null : round6(open),
      high: high === null ? null : round6(high),
      low: low === null ? null : round6(low),
      close: close === null ? null : round6(close),
      volume: round6(Number(volume) / 10 ** pool.quoteDecimals),
      swaps: swaps,
      skipped: skipped,
      calls: calls,
      cut: cut,
    },
  };
}

function candleNote(candle) {
  return (
    "candle " +
    candle.pair +
    " " +
    candle.pool +
    " " +
    candle.hour +
    " close " +
    (candle.close === null ? "none" : candle.close.toFixed(6)) +
    " volume " +
    candle.volume.toFixed(6) +
    " swaps " +
    candle.swaps +
    " calls " +
    candle.calls +
    (candle.skipped ? " skipped " + candle.skipped : "") +
    (candle.cut ? " range cut" : "") +
    (candle.pick === "reused" ? " reused pick" : "")
  );
}

// Runs at minute 7. One row per hour and per pool, one line per pool.
// A key that is already there is not written again, so a rerun adds nothing.
export async function candleRun(env) {
  const meter = { calls: 0 };
  const out = [];

  // The chain is the clock. The candle is the last full hour.
  let head = null;
  let why = "";
  try {
    head = await rpcCounted(meter, "eth_getBlockByNumber", ["latest", false], env);
  } catch (error) {
    await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:432" });
    why = error && error.message ? error.message : String(error);
    console.log("candle head block read failed: " + why);
  }

  let hourSec;
  let fromBlock = 0;
  let toBlock = 0;
  if (head) {
    const headNumber = Number(BigInt(head.number));
    const headTs = Number(BigInt(head.timestamp));
    const end = Math.floor(headTs / HOUR_SECONDS) * HOUR_SECONDS;
    hourSec = end - HOUR_SECONDS;
    try {
      toBlock = await blockNear(end - 1, headNumber, headTs, meter, env);
      fromBlock = await blockNear(hourSec, headNumber, headTs, meter, env);
      if (toBlock < fromBlock) throw new Error("the hour gave an empty block range");
    } catch (error) {
      await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:449" });
      why = error && error.message ? error.message : String(error);
      console.log("candle block lookup failed: " + why);
      head = null;
    }
  }
  if (!head) {
    const nowSec = Math.floor(Date.now() / 1000);
    hourSec = Math.floor(nowSec / HOUR_SECONDS) * HOUR_SECONDS - HOUR_SECONDS;
  }
  const hour = isoHour(hourSec);

    // The clock comes first. Without the head block there is no hour to name.
  if (!head) {
    const text = "candle pick " + hour + " rpc_failed: " + why;
    await addNote(env, "buffy", text, "warn", "worker");
    return text;
  }

  // The pick comes next. A live pick is kept. When a source fails, the last good
  // pick is used and the line says so: an outage must not leave a hole.
  let picks = [];
  let refused = [];
  let pickWhy = "";
  let reusedAt = null;
  // Pools the live pick missed, taken from the stored pick. They still get a row.
  const extra = [];
  try {
    const found = await hunterPicks(meter, env);
    picks = found.picks;
    refused = found.refused;
  } catch (error) {
    await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:480" });
    pickWhy = error && error.message ? error.message : String(error);
    console.log("candle pick lookup failed: " + pickWhy);
  }
  const failedSources = refused.filter(function (r) { return /:source_unavailable$/.test(r); });
  if (pickWhy) {
    const stored = await lastPick(env);
    if (!stored.box) {
      const text =
        "candle pick " +
        hour +
        " rpc_failed: " +
        pickWhy +
        " (no stored pick to reuse" +
        (stored.error ? ": " + stored.error : "") +
        ")";
      await addNote(env, "buffy", text, "warn", "worker");
      return text;
    }
    picks = stored.box.picks;
    reusedAt = String(stored.box.at || "unknown");
    const text = "candle pick " + hour + " reused the pick stored at " + reusedAt + ": " + pickWhy;
    await addNote(env, "buffy", text, "warn", "worker");
    out.push(text);
  } else if (picks.length) {
    // A live pick can come back with fewer pools when one token's lookup fails.
    // The fuller stored pick then stays, so the outage fallback cannot shrink.
    const stored = await lastPick(env);
    if (stored.error) {
      const warn = "candle pick " + hour + " store_warn: " + stored.error;
      console.log(warn);
      await addNote(env, "buffy", warn, "warn", "worker");
      out.push(warn);
    }
    const box = stored.box;
    if (box && box.picks.length > picks.length) {
      const keptAt = String(box.at || "unknown");
      const text =
        "candle pick " +
        hour +
        " live pick has " +
        picks.length +
        " pool" +
        (picks.length === 1 ? "" : "s") +
        ", kept the fuller pick stored at " +
        keptAt +
        " (" +
        box.picks.length +
        " pools)" +
        (failedSources.length ? "; source_unavailable: " + failedSources.join(", ") : "");
      await addNote(env, "buffy", text, "warn", "worker");
      out.push(text);
      // The live pick missed a pool the stored pick has. That pool gets its row for
      // this hour from the stored pick, so the series has no hole for its token.
      const have = new Set(
        picks.map(function (p) {
          return String((p && p.address) || "").toLowerCase();
        })
      );
      for (let i = 0; i < box.picks.length; i = i + 1) {
        const old = box.picks[i];
        const key = String((old && old.address) || "").toLowerCase();
        if (!key || have.has(key)) continue;
        extra.push({ pick: old, storedAt: keptAt });
      }
    } else {
      try {
        await env.RELAY.put(PICK_KEY, JSON.stringify({ at: new Date().toISOString(), picks: picks }), {
          expirationTtl: PICK_TTL,
        });
      } catch (error) {
        await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:550" });
        const why = "pick:last write failed, candles continue: " + (error && error.message ? error.message : String(error));
        console.log(why);
        const warn = "candle pick " + hour + " store_failed: " + why;
        try {
          await addNote(env, "buffy", warn, "warn", "worker");
        } catch (noteError) {
          await reportError(noteError, { env: env, route: "candleRun", source: "src/core-candles.js:556" });
          console.log("candle store warning not saved: " + (noteError && noteError.message ? noteError.message : String(noteError)));
        }
        out.push(warn);
      }
      if (failedSources.length) {
        const warn = "candle pick " + hour + " source_unavailable: " + failedSources.join(", ");
        console.log(warn);
        await addNote(env, "buffy", warn, "warn", "worker");
        out.push(warn);
      }
    }
  }
  if (!picks.length) {
    const text =
      "candle pick " +
      hour +
      " none: " +
      (refused.length ? refused.join(", ") : "no candidate passed the hunter rules");
    await addNote(env, "buffy", text, "warn", "worker");
    return text;
  }

  // Live picks come first, then the stored pools the live pick missed.
  const jobs = [];
  for (let i = 0; i < picks.length; i = i + 1) jobs.push({ pick: picks[i], storedAt: reusedAt });
  for (let i = 0; i < extra.length; i = i + 1) jobs.push(extra[i]);
  for (let i = 0; i < jobs.length; i = i + 1) {
    const pick = jobs[i].pick;
    const storedAt = jobs[i].storedAt;
    const label = pick.symbol + "/USDC " + pick.address;
    const key = CANDLE_PREFIX + hour + ":" + pick.address;

    // Read first. A key that is there is a fact already written for this hour.
    let seen = "";
    try {
      seen = (await env.RELAY.get(key)) || "";
    } catch (error) {
      await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:593" });
      const text = "candle " + label + " " + hour + " store_failed: " + (error && error.message ? error.message : error);
      console.log(text);
      await addNote(env, "buffy", text, "warn", "worker");
      out.push(text);
      continue;
    }
    if (seen) {
      out.push("candle " + label + " " + hour + " already stored");
      continue;
    }

    try {
      const metaResult = await poolMeta(env, meter, pick);
      const pool = Object.assign({ id: pick.address, address: pick.address, base: pick.symbol }, metaResult.meta);
      const built = await poolCandle(meter, pool, fromBlock, toBlock, env);
      if (built.swaps === 0) {
        // No Swap log means the pool is not a concentrated pool, or it was quiet.
        // The hunter refuses such a pool; here it gets a line and no row.
        const text = "candle " + label + " " + hour + " no swaps: no Swap log in the hour";
        await addNote(env, "buffy", text, "warn", "worker");
        out.push(text);
        continue;
      }
      const candle = built.candle;
      candle.hour = hour;
      candle.ts = Date.now();
      candle.pick = storedAt === null ? "live" : "reused";
      if (storedAt !== null) candle.pickStoredAt = storedAt;
      await env.RELAY.put(key, JSON.stringify(candle), { expirationTtl: CANDLE_TTL });
      const text =
        candleNote(candle) +
        (metaResult.warnings.length ? " warnings: " + metaResult.warnings.join(" | ") : "");
      await addNote(env, "buffy", text, "info", "worker");
      out.push(text);
    } catch (error) {
      await reportError(error, { env: env, route: "candleRun", source: "src/core-candles.js:628" });
      const text =
        "candle " + label + " " + hour + " rpc_failed: " + (error && error.message ? error.message : String(error));
      console.log(text);
      try {
        await addNote(env, "buffy", text, "warn", "worker");
      } catch (noteError) {
        await reportError(noteError, { env: env, route: "candleRun", source: "src/core-candles.js:634" });
        console.log("candle failure note not saved: " + (noteError && noteError.message ? noteError.message : String(noteError)));
      }
      out.push(text);
    }
  }

  return out.join(" | ");
}

