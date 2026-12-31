// PURPOSE: Keeper check and watchdog. Imported by core.js and core-candles.js.
// Keeper check and watchdog. Imported by core.js and core-candles.js.
import {
  AAVE_POOL,
  BEAT_KEY,
  BEAT_STALE_MS,
  CHUNK_BLOCKS,
  DAY_BLOCKS,
  DAY_KEY_PREFIX,
  GAS_LOW_GWEI,
  KEEPER_DEPTH,
  KEEPER_LOGS,
  KEEPER_OPERATOR,
  KEEPER_OWNER,
  LIQ_TOPIC,
  OPERATOR_LOWER,
  OPERATOR_MIN_WEI,
  OUTBOUND_TIMEOUT_MS,
  OWNER_MIN_WEI,
  RPC_URLS,
  addNote,
  buildReport,
  raiseAlert,
  sendReport,
} from "./core-base.js";
import { reportError } from "./report.js";
/* ------------------------------------------------------------- keeper */

export function hostOf(url, env) {
  try {
    return new URL(url).host;
  } catch (e) {
    void reportError(e, { env: env, route: "hostOf", source: "src/core-keeper.js:30" });
    console.log("URL host lookup failed: " + (e && e.message ? e.message : String(e)));
    return url;
  }
}

// Ask each endpoint in turn. Throw with every reason when all of them fail.
export async function rpc(method, params, env) {
  const failures = [];
  for (let i = 0; i < RPC_URLS.length; i = i + 1) {
    try {
      const res = await fetch(RPC_URLS[i], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params || [] }),
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });
      if (!res.ok) {
        const why = method + " -> HTTP " + res.status + " at " + hostOf(RPC_URLS[i], env);
        failures.push(why);
        console.log("RPC host failed: " + why);
        continue;
      }
      const data = await res.json();
      if (!data || data.error) {
        const why = method + " -> " + ((data && data.error && data.error.message) || "RPC error") + " at " + hostOf(RPC_URLS[i], env);
        failures.push(why);
        console.log("RPC host failed: " + why);
        continue;
      }
      return data.result;
    } catch (error) {
      await reportError(error, { env: env, route: "rpc", source: "src/core-keeper.js:61" });
      const why = method + " -> " + (error && error.message ? error.message : error) + " at " + hostOf(RPC_URLS[i], env);
      failures.push(why);
      console.log("RPC host failed: " + why);
    }
  }
  throw new Error(failures.join("; ") || method + " -> every RPC endpoint failed");
}

// Wei (hex) to ETH with 6 decimals, as a string. No rounding, just a cut.
function eth(weiHex) {
  const wei = BigInt(weiHex);
  const unit = BigInt("1000000000000000000");
  const whole = wei / unit;
  const frac = (wei % unit) / BigInt("1000000000000");
  return whole.toString() + "." + frac.toString().padStart(6, "0");
}

function gwei(weiHex) {
  return (Number(BigInt(weiHex)) / 1000000000).toFixed(2);
}

// The liquidator is the third word of the data, not a topic.
function liquidatorOf(log) {
  const data = String((log && log.data) || "");
  if (data.length < 2 + 64 * 3) return "";
  const word = data.slice(2 + 64 * 2, 2 + 64 * 3);
  return "0x" + word.slice(24).toLowerCase();
}

// Count this operator's Liquidations on the Aave V3 Pool over the last day.
// A chunk that fails is skipped and counted, so one bad range does not hide the rest.
async function scanLiquidations(block, env) {
  const from = Math.max(0, block - DAY_BLOCKS + 1);
  let liquidations = 0;
  let failed = 0;
  const reasons = [];
  const assets = new Set();
  for (let start = from; start <= block; start = start + CHUNK_BLOCKS) {
    const end = Math.min(start + CHUNK_BLOCKS - 1, block);
    let logs;
    try {
      logs = await rpc("eth_getLogs", [
        {
          address: AAVE_POOL,
          fromBlock: "0x" + start.toString(16),
          toBlock: "0x" + end.toString(16),
          topics: [LIQ_TOPIC],
        },
      ], env);
      if (!Array.isArray(logs)) throw new Error("eth_getLogs returned no log list");
    } catch (error) {
      await reportError(error, { env: env, route: "scanLiquidations", source: "src/core-keeper.js:112" });
      failed = failed + 1;
      const why = error && error.message ? error.message : String(error);
      reasons.push(why);
      console.log("liquidation chunk failed: blocks " + start + "-" + end + ": " + why);
      continue;
    }
    const list = logs;
    for (let i = 0; i < list.length; i = i + 1) {
      if (liquidatorOf(list[i]) !== OPERATOR_LOWER) continue;
      liquidations = liquidations + 1;
      const debt = String((list[i].topics && list[i].topics[2]) || "").toLowerCase();
      if (debt) assets.add(debt);
    }
  }
  return { liquidations: liquidations, assets: assets.size, failed: failed, reasons: reasons };
}

export async function keeperCheck(env) {
  let step = "eth_blockNumber";
  let block = 0;
  let text;
  let rec = null;
  try {
    block = Number(BigInt(await rpc("eth_blockNumber", [], env)));
    step = "eth_getLogs";
    const from = block - KEEPER_DEPTH + 1;
    const logs = await rpc("eth_getLogs", [
      {
        address: KEEPER_LOGS,
        fromBlock: "0x" + from.toString(16),
        toBlock: "0x" + block.toString(16),
      },
    ], env);
    if (!Array.isArray(logs)) throw new Error("eth_getLogs returned no log list");
    const count = logs.length;
    step = "eth_getBalance";
    const operatorWei = await rpc("eth_getBalance", [KEEPER_OPERATOR, "latest"], env);
    const ownerWei = await rpc("eth_getBalance", [KEEPER_OWNER, "latest"], env);
    step = "eth_getTransactionCount";
    const nonce = Number(BigInt(await rpc("eth_getTransactionCount", [KEEPER_OPERATOR, "latest"], env)));

    // These two are nice to have, so a failure here does not fail the whole check.
    let gasGwei = "unknown";
    let gasError = "";
    try {
      gasGwei = gwei(await rpc("eth_gasPrice", [], env));
    } catch (error) {
      await reportError(error, { env: env, route: "keeperCheck", source: "src/core-keeper.js:159" });
      gasGwei = "unknown";
      gasError = error && error.message ? error.message : String(error);
      console.log("keeper gas price read failed: " + gasError);
    }
    const scan = await scanLiquidations(block, env);

    text =
      "keeper check: block " +
      block +
      ", logs " +
      count +
      ", operator " +
      eth(operatorWei) +
      " ETH nonce " +
      nonce +
      ", owner " +
      eth(ownerWei) +
      " ETH, gas " +
      gasGwei +
      (gasError ? " (gas price read failed: " + gasError + ")" : "") +
      " gwei, liquidations " +
      scan.liquidations +
      (scan.failed
        ? " (scan incomplete: " + scan.failed + " chunks failed" + (scan.reasons.length ? "; last: " + scan.reasons[scan.reasons.length - 1] : "") + ")"
        : "");

    try {
      rec = {
        day: new Date().toISOString().slice(0, 10),
        block: block,
        logs: count,
        operatorEth: eth(operatorWei),
        ownerEth: eth(ownerWei),
        nonce: nonce,
        gasGwei: gasGwei,
        liquidations: scan.liquidations,
        assets: scan.assets,
        chunksFailed: scan.failed,
        ts: Date.now(),
      };
      await env.RELAY.put(DAY_KEY_PREFIX + rec.day, JSON.stringify(rec), { expirationTtl: 7776000 });
    } catch (error) {
      await reportError(error, { env: env, route: "keeperCheck", source: "src/core-keeper.js:201" });
      const why = error && error.message ? error.message : String(error);
      const line = "day record not saved: " + why;
      console.log(line);
      text = text + " (" + line + ")";
    }

    // Balance guards. A keeper with no gas earns nothing.
    if (BigInt(operatorWei) < OPERATOR_MIN_WEI) {
      await raiseAlert(
        env,
        "keeper balance: operator " + eth(operatorWei) + " ETH, under 0.000200. Top it up.",
        "alert",
        "balance-operator"
      );
    }
    if (BigInt(ownerWei) < OWNER_MIN_WEI) {
      await raiseAlert(
        env,
        "keeper balance: owner " + eth(ownerWei) + " ETH, under 0.000200. Top it up.",
        "alert",
        "balance-owner"
      );
    }
    if (gasGwei !== "unknown" && Number(gasGwei) <= GAS_LOW_GWEI) {
      await raiseAlert(
        env,
        "gas is low: " + gasGwei + " gwei. Good moment for a repay if a borrower is hot.",
        "info",
        "gas-low"
      );
    }
  } catch (error) {
    await reportError(error, { env: env, route: "keeperCheck", source: "src/core-keeper.js:233" });
    const why = error && error.message ? error.message : String(error);
    text = "keeper check failed at " + step + (block ? " (block " + block + ")" : "") + ": " + why;
    rec = null;
    console.log("keeper check failed: " + text);
  }
  // The mail goes out before the note, so the note can say whether it went.
  // With no sender set the note text is exactly what it was before.
  const report = buildReport(rec, text);
  // The key holds the day and the block, so a rerun on a new block, or a good run
  // after a failed one, is a new mail; the same run twice is one mail.
  const mailed = await sendReport(env, report, "relay-report/" + report.day + "/" + (rec ? rec.block : "failed"));
  if (mailed.sent !== "off") text = text + ", report " + mailed.sent;
  let noteError = "";
  try {
    const saved = await addNote(env, "buffy", text, "info");
    if (saved.error) {
      noteError = "keeper note not saved: " + saved.error;
      console.log(noteError);
    }
  } catch (error) {
    await reportError(error, { env: env, route: "keeperCheck", source: "src/core-keeper.js:253" });
    noteError = "keeper note not saved: " + (error && error.message ? error.message : String(error));
    console.log(noteError);
  }
  if (noteError) text = text + " | " + noteError;
  return text;
}

// Runs every 5 minutes. Writes an alert when the keeper has gone quiet.
export async function watchdog(env) {
  const raw = await env.RELAY.get(BEAT_KEY);
  let last = 0;
  let note = "";
  let damage = "";
  if (raw !== null && raw !== undefined && raw !== "") {
    try {
      const beat = JSON.parse(raw);
      last = Number(beat.ts || 0);
      note = String(beat.note || "");
    } catch (e) {
      await reportError(e, { env: env, route: "watchdog", source: "src/core-keeper.js:272" });
      damage = e && e.message ? e.message : String(e);
      console.log("heartbeat record damaged, treating as no heartbeat: " + damage);
    }
  }
  if (!last) {
    const alertText = "keeper watchdog: no heartbeat yet" + (damage ? " (stored heartbeat was damaged: " + damage + ")" : "") + ". Post /heartbeat from the keeper.";
    await raiseAlert(env, alertText, "alert", "beat-missing");
    return "no heartbeat";
  }
  const age = Date.now() - last;
  if (age > BEAT_STALE_MS) {
    const mins = Math.round(age / 60000);
    await raiseAlert(
      env,
      "keeper watchdog: last heartbeat " + mins + " minutes ago" + (note ? " (" + note + ")" : "") + ". Check the keeper.",
      "alert",
      "beat-stale"
    );
    return "stale";
  }
  return "ok";
}

