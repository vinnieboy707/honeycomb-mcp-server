// PURPOSE: Build one report from one day record.
// Build one report from one day record.
//
//   node scripts/report.mjs day.json
//   curl -s "https://.../stats?days=1&token=..." | node scripts/report.mjs
//
// The input is the JSON that GET /stats returns, or one record of it.
// The output is plain text: a short summary, then every problem with two ways
// to act on it - a command you can run, and a link you can open.
//
// This script sends nothing. It prints. A human or a mailer sends it.

import { readFileSync } from "node:fs";

const DOCS = "https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker";
const LINKS = {
  readme: DOCS + "/README.md",
  policy: DOCS + "/POLICY.md",
  devices: DOCS + "/DEVICES.md",
  deploy: DOCS + "/README.md#deploy-run-on-vdizzle-one-line-each-inside-relay-worker",
  wrangler: "https://dash.cloudflare.com/?to=/:account/workers-and-pages",
  supabase: "https://supabase.com/dashboard/project/cgahfflzotplqsanetbb",
  page: "https://honeycomb-relay.chronos707.workers.dev/",
};

const MIN_WEI = 200000000000000n; // 0.0002 ETH
const MIN_ETH = 0.0002;
const LOW_GAS_GWEI = 0.01;

function read() {
  const file = process.argv[2];
  if (file) return readFileSync(file, "utf8").trim();
  return readFileSync(0, "utf8").trim();
}

function ethFromWei(wei) {
  const s = String(wei || "0");
  const whole = s.length > 18 ? s.slice(0, s.length - 18) : "0";
  const frac = s.length > 18 ? s.slice(-18, -12) : s.padStart(18, "0").slice(0, 6);
  return whole + "." + frac;
}

let text;
try {
  text = read();
} catch (error) {
  console.error("cannot read input: " + error.message);
  process.exit(2);
}

if (!text) {
  console.error("no input. pass a file or pipe /stats JSON in.");
  process.exit(2);
}

let data;
try {
  data = JSON.parse(text);
} catch (error) {
  console.error("input is not JSON: " + error.message);
  process.exit(2);
}

// GET /stats answers {ok, days: <count>, records: [...]}. Read records first: an
// older version read data.days, which is a number, and so reported an empty day.
const days = Array.isArray(data)
  ? data
  : Array.isArray(data.records)
  ? data.records
  : Array.isArray(data.days)
  ? data.days
  : [data];
if (days.length === 0) {
  console.error("input holds no day record.");
  process.exit(2);
}

const d = days[0];
const problems = [];

// The Worker stores ETH as text with 6 decimals (operatorEth, ownerEth) and gas as
// text (gasGwei). An older record shape held wei; both are read.
const op = typeof d.operatorEth === "string" ? d.operatorEth : ethFromWei(d.operatorWei);
const own = typeof d.ownerEth === "string" ? d.ownerEth : ethFromWei(d.ownerWei);
const opLow = typeof d.operatorEth === "string" ? Number(d.operatorEth) < MIN_ETH : Boolean(d.operatorWei) && BigInt(d.operatorWei) < MIN_WEI;
const ownLow = typeof d.ownerEth === "string" ? Number(d.ownerEth) < MIN_ETH : Boolean(d.ownerWei) && BigInt(d.ownerWei) < MIN_WEI;
const gasNum = d.gasGwei === null || d.gasGwei === undefined || d.gasGwei === "" ? NaN : Number(d.gasGwei);

if (opLow) {
  problems.push({
    what: "The operator holds " + op + " ETH, under the 0.0002 ETH guard.",
    why: "With no gas the keeper cannot repay a borrower. A liquidation window can pass.",
    cmd: "Send ETH to the operator address, or top up from the owner wallet.",
    link: LINKS.wrangler,
    linkText: "Open the Worker dashboard",
  });
}

if (ownLow) {
  problems.push({
    what: "The owner holds " + own + " ETH, under the guard.",
    why: "The owner is the refill path for the operator. Both low means one step from empty.",
    cmd: "Refill the owner wallet, then re-run the daily check from the dashboard.",
    link: LINKS.wrangler,
    linkText: "Open the Worker dashboard",
  });
}

if (Number.isFinite(gasNum) && gasNum <= LOW_GAS_GWEI) {
  problems.push({
    what: "Gas is " + d.gasGwei + " gwei.",
    why: "This is a cheap window. Repaying a borrower now costs the least.",
    cmd: "Run the keeper sweep now, while gas is low.",
    link: LINKS.page,
    linkText: "Open the relay page",
  });
}

if (typeof d.chunksFailed === "number" && d.chunksFailed > 0) {
  problems.push({
    what: d.chunksFailed + " block ranges of the daily scan failed.",
    why: "The liquidation count is then too low. The ledger is wrong, not just slow.",
    cmd: "Check the RPC, then run: npx wrangler dev --test-scheduled  (on the laptop)",
    link: LINKS.readme,
    linkText: "Read the cron section",
  });
}

if (typeof d.liquidations === "number" && d.liquidations > 0) {
  problems.push({
    what: d.liquidations + " liquidation call(s) from this operator in the last day.",
    why: "This is income or a rescue. It needs a human eye, not a number in a table.",
    cmd: "Open the day record in Supabase and read the debt assets.",
    link: LINKS.supabase,
    linkText: "Open Chronos",
  });
}

const lines = [];
lines.push("HONEYCOMB RELAY - DAILY REPORT");
lines.push("");
lines.push("Day: " + (d.day || "unknown") + "   Block: " + (d.block || "unknown"));
lines.push("Operator: " + op + " ETH   Owner: " + own + " ETH");
lines.push("Nonce: " + (d.nonce == null ? "?" : d.nonce) + "   Gas: " + (d.gasGwei == null ? "?" : d.gasGwei) + " gwei");
lines.push("Liquidations: " + (d.liquidations == null ? "?" : d.liquidations) + "   Failed ranges: " + (d.chunksFailed == null ? "?" : d.chunksFailed));
lines.push("");

if (problems.length === 0) {
  lines.push("RESULT: nothing needs you today.");
  lines.push("");
  lines.push("The guard held, both balances are above 0.0002 ETH and the scan read every range.");
} else {
  lines.push("RESULT: " + problems.length + " item(s) need a decision.");
  lines.push("");
  let n = 0;
  for (const p of problems) {
    n += 1;
    lines.push(n + ". " + p.what);
    lines.push("   Why: " + p.why);
    lines.push("   Do:  " + p.cmd);
    lines.push("   Open: " + p.linkText + " - " + p.link);
    lines.push("");
  }
}

lines.push("Links");
lines.push("  Relay page:      " + LINKS.page);
lines.push("  How it runs:     " + LINKS.readme);
lines.push("  The rules:       " + LINKS.policy);
lines.push("  The devices:     " + LINKS.devices);
lines.push("  Deploy steps:    " + LINKS.deploy);
lines.push("");
lines.push("Nothing in this report was sent by a key holder. The relay reads, it does not sign.");

console.log(lines.join("\n"));
