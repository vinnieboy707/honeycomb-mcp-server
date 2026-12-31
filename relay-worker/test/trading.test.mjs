// PURPOSE: Boundary check: recording must not become moving money.
// Boundary check: recording must not become moving money.
//
//   node test/trading.test.mjs
//
//   It reads TRADING.md, contract.json (the `trading` row), src/index.js and src/core.js.
// It checks three things:
//   1. the documents and the frozen row agree;
//   2. the caps are numbers, and none of them is loose;
//   3. the relay code still holds no trading, signing or sending text.
//
// It does NOT test a trade. No quoter and no signer exist, so there is nothing to
// test. The last lines of this output say that plainly.
//
// A failure prints four lines:
//   WHY   - what broke and what it costs
//   FIX   - the exact step to put it back
//   ALT   - the way to change the contract on purpose
//   DOC   - the link to read first

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

let pass = 0;
let fail = 0;

function ok(name) {
  pass += 1;
  console.log("  ok   " + name);
}

function need(condition, id, what, why, fix, alt, doc) {
  if (condition) {
    ok(id);
    return;
  }
  fail += 1;
  console.log("  FAIL " + id);
  console.log("       WHY  " + what + " " + why);
  console.log("       FIX  " + fix);
  console.log("       ALT  " + alt);
  console.log("       DOC  " + doc);
}

const contract = JSON.parse(readFileSync(join(root, "contract.json"), "utf8"));
const indexSource = readFileSync(join(root, contract.source.file), "utf8");
const coreSource = [
  "src/core.js",
  "src/core-base.js",
  "src/core-keeper.js",
  "src/core-candles.js",
  "src/core-page.js",
].map((file) => readFileSync(join(root, file), "utf8")).join("\n");
const source = indexSource + "\n" + coreSource;

const t = contract.trading;
const docPath = t && t.doc ? t.doc : "TRADING.md";
const docFile = join(root, docPath);
const doc = existsSync(docFile) ? readFileSync(docFile, "utf8") : "";

const docUrl =
  "https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/" +
  docPath;
const changeAlt =
  "Change the trading row in contract.json and " + docPath + " in the same commit, " +
  "write the reason in the commit message, and add a line to README.md.";

console.log("trading boundary, contract version " + contract.version);

// 1. The frozen row is there and it says the relay does not move money.
need(
  Boolean(t) && typeof t === "object",
  "trading:row",
  "contract.json holds no trading row.",
  "Without it the boundary between a record and a trade is a comment, not a fact.",
  "Add the trading object to contract.json, as TRADING.md describes.",
  changeAlt,
  docUrl
);

need(
  Boolean(t) && t.moves_money === false,
  "trading:no-money",
  "The trading row does not say moves_money: false.",
  "The relay must never gain a money path by a silent edit.",
  "Set moves_money to false. A true value needs a new folder and a full review.",
  "There is no allowed change to this rule. It is a safety limit.",
  docUrl
);

need(
  Boolean(t) && t.signer === "not built",
  "trading:no-signer",
  "The trading row does not say signer: not built.",
  "A claim that a signer exists, when none does, is exactly what R11 forbids.",
  "Set signer to \"not built\" until a reviewed signer exists in its own folder.",
  changeAlt,
  docUrl
);

need(
  doc !== "",
  "trading:doc",
  docPath + " is missing.",
  "The plan has no home, so the next reader invents one.",
  "Restore " + docPath + " from the last good commit.",
  changeAlt,
  docUrl
);

need(
  doc.includes(t ? t.rule : "\u0000"),
  "trading:rule",
  "The rule in contract.json is not in " + docPath + ".",
  "One sentence, two places: a reader cannot tell which one is current.",
  "Put the exact sentence from contract.json at the top of " + docPath + ".",
  changeAlt,
  docUrl
);

// 2. The three parts are named, and no part inside this folder holds a key.
const parts = (t && t.parts) || [];
need(
  parts.length === 3,
  "trading:parts",
  "The trading row lists " + parts.length + " parts, want 3.",
  "Watcher, quoter and signer must each be named, or one of them is a surprise.",
  "List the three parts in contract.json: watcher, quoter, signer.",
  changeAlt,
  docUrl
);

for (const p of parts) {
  const id = "trading:part:" + String(p.name).toLowerCase();
  need(
    doc.includes(p.name),
    id + ":doc",
    docPath + " does not name the " + p.name + ".",
    "A part nobody documents is a part nobody reviews.",
    "Add the " + p.name + " to the table in " + docPath + ".",
    changeAlt,
    docUrl
  );

  // A part that holds a key is never inside this folder.
  need(
    !(p.holds_key && p.file),
    id + ":key",
    "The " + p.name + " holds a key and lives at " + p.file + ".",
    "A key in this folder breaks R3 and R4 at once.",
    "A key-holding part gets file: null and its own folder, its own checks and its own review.",
    "There is no allowed change to this rule. It is a safety limit.",
    docUrl
  );

  // A part that is not built must say so, and must not name a file.
  if (p.built === false) {
    need(
      p.file === null || p.file === undefined,
      id + ":unbuilt-file",
      "The " + p.name + " is marked not built but names a file.",
      "A file that does not exist is a claim with no check.",
      "Set its file to null until the file exists and the check reads it.",
      changeAlt,
      docUrl
    );
  }
}

// 3. Every cap is a number, and none of them is loose.
const caps = (t && t.caps) || [];
const byId = {};
for (const c of caps) byId[c.id] = c.value;

need(
  caps.length >= 8,
  "trading:caps",
  "The trading row lists " + caps.length + " caps, want at least 8.",
  "A short cap list is a loose boundary.",
  "Put the missing caps back, as TRADING.md lists them.",
  changeAlt,
  docUrl
);

for (const c of caps) {
  const id = "trading:cap:" + c.id;
  need(
    typeof c.value === "number" && Number.isFinite(c.value),
    id + ":number",
    "Cap " + c.id + " is not a number.",
    "A cap you cannot compare is not a limit.",
    "Use a plain number for " + c.id + ".",
    changeAlt,
    docUrl
  );
  need(
    doc.includes(c.id),
    id + ":doc",
    docPath + " does not name the cap " + c.id + ".",
    "A cap the document does not hold is a number in the dark.",
    "Add a row for " + c.id + " to the caps table in " + docPath + ".",
    changeAlt,
    docUrl
  );
}

need(
  byId.MAX_TRADE_USD <= byId.MAX_TRADE_USD_CEILING,
  "trading:cap:size",
  "MAX_TRADE_USD (" + byId.MAX_TRADE_USD + ") is above the ceiling (" + byId.MAX_TRADE_USD_CEILING + ").",
  "One trade above the ceiling can lose the whole float.",
  "Lower MAX_TRADE_USD, or raise the ceiling on purpose with a reason.",
  changeAlt,
  docUrl
);
need(
  byId.MAX_DAY_LOSS_PCT <= 5,
  "trading:cap:day-loss",
  "MAX_DAY_LOSS_PCT (" + byId.MAX_DAY_LOSS_PCT + ") is above 5.",
  "A day loss above 5 percent of the float is a bank account, not a limit.",
  "Set it to 5 or lower.",
  changeAlt,
  docUrl
);
need(
  byId.SLIPPAGE_BPS <= 100,
  "trading:cap:slippage",
  "SLIPPAGE_BPS (" + byId.SLIPPAGE_BPS + ") is above 100.",
  "A wide slippage cap turns a win into a loss and invites a sandwich.",
  "Set it to 100 basis points or lower.",
  changeAlt,
  docUrl
);
need(
  byId.MIN_EDGE_BPS >= 20,
  "trading:cap:edge",
  "MIN_EDGE_BPS (" + byId.MIN_EDGE_BPS + ") is below 20.",
  "Below this, the cost noise is larger than the edge.",
  "Set it to 20 basis points or higher.",
  changeAlt,
  docUrl
);
need(
  byId.COOLDOWN_AFTER_REVERT_MS >= 30000,
  "trading:cap:cooldown",
  "COOLDOWN_AFTER_REVERT_MS (" + byId.COOLDOWN_AFTER_REVERT_MS + ") is below 30000.",
  "A short cooldown lets one dead pool burn gas in a loop.",
  "Set it to 30000 ms or higher.",
  changeAlt,
  docUrl
);

// 4. The relay code holds no trading, signing or sending text.
for (const f of (t && t.forbidden) || []) {
  need(
    !source.includes(f.text),
    "trading:forbid:" + f.id,
    "The relay code now holds the text \"" + f.text + "\".",
    f.why,
    "Remove it. A trader lives in its own folder, with its own key store.",
    "There is no allowed change to this rule. It is a safety limit.",
    docUrl
  );
}

// 5. The document does not promise money, and it names this check.
for (const word of (t && t.claim_words) || []) {
  need(
    !doc.toLowerCase().includes(word.toLowerCase()),
    "trading:claim:" + word.replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
    docPath + " holds the word \"" + word + "\".",
    "No one has measured a profit, so no promise is allowed here.",
    "Delete the word. Write what was measured, with its window and its sample size.",
    changeAlt,
    docUrl
  );
}

need(
  doc.includes("node test/trading.test.mjs"),
  "trading:named",
  docPath + " does not name node test/trading.test.mjs.",
  "A check the document does not name is a check nobody runs.",
  "Add the command under \"How to check this file\".",
  changeAlt,
  docUrl
);

need(
  doc.includes("## What is not built"),
  "trading:gaps",
  docPath + " has no \"What is not built\" section.",
  "A reader must see the gaps before the plan, not after a loss.",
  "Add the section, and list what does not exist.",
  changeAlt,
  docUrl
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
console.log("");
console.log("NOT CHECKED");
console.log("  - no quoter, so no quote is tested");
console.log("  - no signer, so no transaction is built, signed or sent");
console.log("  - no profit, so no number in this file is a result");
process.exit(fail === 0 ? 0 : 1);
