// PURPOSE: Anti-regression check for the relay.
// Anti-regression check for the relay.
//
// It reads contract.json and compares the frozen facts with src/index.js and
// wrangler.toml. It needs no network and no package.
//
// Run:  node test/regression.test.mjs
// Exit 0 = the contract holds. Exit 1 = a frozen fact changed.
//
// A failure prints four lines:
//   WHY   - what broke and what it costs
//   FIX   - the exact step to put it back
//   ALT   - the way to change the contract on purpose
//   DOC   - the link to read first

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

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
const toml = readFileSync(join(root, "wrangler.toml"), "utf8");
const readme = readFileSync(join(root, "README.md"), "utf8");
const policy = readFileSync(join(root, "POLICY.md"), "utf8");

let pass = 0;
let fail = 0;

function ok(name) {
  pass += 1;
  console.log("  ok   " + name);
}

function bad(id, what, why, fix, alt, doc) {
  fail += 1;
  console.log("  FAIL " + id);
  console.log("       WHY  " + what + " " + why);
  console.log("       FIX  " + fix);
  console.log("       ALT  " + alt);
  console.log("       DOC  " + doc);
}

function need(condition, id, what, why, fix, alt, doc) {
  if (condition) ok(id);
  else bad(id, what, why, fix, alt, doc);
}

const doc = contract.source.doc;
const changeAlt =
  "Change contract.json in the same commit, write the reason in the commit " +
  "message, and add a line to README.md. A silent change is a regression.";

console.log("contract version " + contract.version + ", frozen " + contract.frozen_at);

// 1. Every endpoint still exists in the code.
for (const e of contract.endpoints) {
  need(
    source.includes('"' + e.path + '"') || source.includes("'" + e.path + "'"),
    "endpoint:" + e.id,
    "Route " + e.path + " is not in " + contract.source.file + ".",
    e.why,
    "Put the route back, or restore the file from the last good commit: " +
      "git log --oneline -- " + contract.source.file,
    changeAlt,
    doc
  );
}

// 2. The README still lists the endpoint, so the docs match the code.
for (const e of contract.endpoints) {
  need(
    readme.includes(e.path),
    "docs:" + e.id,
    "README.md does not mention " + e.path + ".",
    "A client reads the README. A route with no line here is a silent change.",
    "Add " + e.path + " to the Endpoints list in README.md.",
    changeAlt,
    doc
  );
}

// 3. Every frozen constant is still the same text.
for (const c of contract.constants) {
  need(
    source.includes(c.text),
    "const:" + c.id,
    "The code no longer holds: " + c.text,
    c.why,
    "Put this exact text back: " + c.text,
    changeAlt,
    doc
  );
}

// 4. The dangerous patterns are still absent.
for (const f of contract.forbidden) {
  need(
    !source.includes(f.text),
    "forbid:" + f.id,
    "The code now holds the text \"" + f.text + "\".",
    f.why,
    "Remove it. If a comment needs the word, write it in words, not as code.",
    "There is no allowed change to this rule. It is a safety limit.",
    doc
  );
}

// 5. wrangler.toml keeps the bindings, the crons and the secret name.
const w = contract.wrangler;
need(toml.includes('binding = "' + w.kv_binding + '"'), "toml:kv", "The KV binding " + w.kv_binding + " is gone.", "The Worker cannot read one message without it.", "Put the [[kv_namespaces]] block back with binding = \"" + w.kv_binding + "\".", changeAlt, w.doc);
need(toml.includes('binding = "' + w.ai_binding + '"'), "toml:ai", "The AI binding " + w.ai_binding + " is gone.", "/ai and /embed answer 502 without it.", "Put the [ai] block back.", changeAlt, w.doc);
for (const cron of w.crons) {
  need(toml.includes('"' + cron + '"'), "toml:cron:" + cron.replace(/ /g, "_"), "The cron \"" + cron + "\" is gone.", "A missing cron stops the daily check or the watchdog.", "Put the string back in crons = [...].", changeAlt, w.doc);
}
need(toml.includes(w.secret_name), "toml:secret", "The name " + w.secret_name + " is gone from wrangler.toml.", "The deploy note must name the secret you set.", "Put the comment line back: npx wrangler secret put " + w.secret_name, changeAlt, w.doc);

// 6. The contract file itself is readable and complete.
need(contract.endpoints.length >= 11, "contract:endpoints", "contract.json lists " + contract.endpoints.length + " endpoints.", "The list must cover every route or the check misses one.", "Add the missing route to contract.json.", changeAlt, doc);
need(contract.forbidden.length >= 4, "contract:forbidden", "contract.json lists " + contract.forbidden.length + " forbidden patterns.", "A short list lets unsafe code in.", "Add the pattern back.", changeAlt, doc);

// 7. The documents and the gate name the same checks.
const ck = contract.checks;
for (const cmd of ck.commands) {
  const short = cmd.split("/")[1];
  need(
    readme.includes(cmd),
    "check:readme:" + short,
    "README.md does not name " + cmd + ".",
    ck.why,
    "Add the line to the deploy block in README.md.",
    changeAlt,
    ck.doc
  );
  need(
    policy.includes(cmd),
    "check:policy:" + short,
    "POLICY.md does not name " + cmd + ".",
    ck.why,
    "Add the command to rule R7 in POLICY.md.",
    changeAlt,
    ck.doc
  );
}

// 8. The rules in POLICY.md and the rows of the policy table are one set (R11).
const sql = readFileSync(join(root, "supabase/sql/policy_rules.sql"), "utf8");
const ruleIds = [...policy.matchAll(/^R(\d+)\. /gm)].map((m) => "R" + m[1]);
need(
  ruleIds.length >= 11,
  "rule:count",
  "POLICY.md states " + ruleIds.length + " rules.",
  "R11 says every rule is one name in three places. A missing rule breaks the count.",
  "Write the rule back in POLICY.md, with a row in the enforcement table.",
  changeAlt,
  contract.checks.doc
);
for (const id of ruleIds) {
  need(
    sql.includes("('" + id + "'"),
    "rule:sql:" + id,
    id + " has no row in relay_policy_rules.",
    "R11: a rule that the database does not hold is a rule no review can list.",
    "Add the row to supabase/sql/policy_rules.sql and run it in the SQL editor.",
    changeAlt,
    contract.checks.doc
  );
  need(
    policy.includes("| " + id + " |"),
    "rule:policy:" + id,
    id + " has no row in the enforcement table of POLICY.md.",
    "A rule with no named check is a wish.",
    "Add the row: rule, what enforces it, and what fails when it breaks.",
    changeAlt,
    contract.checks.doc
  );
}

// 9. The label file cannot silently lose a label or a chain field.
const labelsSql = readFileSync(join(root, "supabase/sql/table_labels.sql"), "utf8");
const pairs = [...labelsSql.matchAll(/\(\s*'([a-z_]+)'\s*,\s*'([^']*)'\s*\)/g)].map((m) => ({
  t: m[1],
  label: m[2],
}));
const names = pairs.map((p) => p.t);
need(
  pairs.length >= 40,
  "labels:count",
  "table_labels.sql holds " + pairs.length + " labels.",
  "A table with no label is a table two readers will disagree about.",
  "Add the label back to supabase/sql/table_labels.sql.",
  changeAlt,
  contract.checks.doc
);
need(
  new Set(names).size === names.length,
  "labels:unique",
  "table_labels.sql names a table twice.",
  "Two labels for one table means the last one wins and nobody knows which.",
  "Remove the duplicate line.",
  changeAlt,
  contract.checks.doc
);
for (const p of pairs) {
  const okChain = /^chain: (arbitrum-one|base|none|per row, read )/.test(p.label);
  const okWriter = p.label.includes("| writer: ");
  need(okChain && okWriter, "labels:" + p.t, "The label for " + p.t + " is missing its chain or its writer.", "A label without both parts cannot separate Base from Arbitrum One.", "Write it as: chain: <chain> | writer: <who writes> | <what it holds>.", changeAlt, contract.checks.doc);
}
for (const view of ["label_drift", "label_health"]) {
  need(
    labelsSql.includes("view public." + view),
    "labels:view:" + view,
    "table_labels.sql does not create " + view + ".",
    "Without it a drift between this file and the database has no failure.",
    "Put the create or replace view " + view + " statement back.",
    changeAlt,
    contract.checks.doc
  );
}

// 10. The trading row still says the relay records and does not move money.
//     test/trading.test.mjs holds the deep checks. This one only holds the fact.
const tr = contract.trading;
need(
  Boolean(tr) && typeof tr === "object",
  "trading:row",
  "contract.json holds no trading row.",
  "The line between a record and a trade would exist only in a comment.",
  "Add the trading object, as TRADING.md describes.",
  changeAlt,
  doc
);
need(
  Boolean(tr) && tr.moves_money === false,
  "trading:no-money",
  "The trading row does not say moves_money: false.",
  "A true value would mean the relay gained a money path by a silent edit.",
  "Set it back to false. A money path needs its own folder and its own review.",
  "There is no allowed change to this rule. It is a safety limit.",
  doc
);
need(
  Boolean(tr) && tr.signer === "not built",
  "trading:no-signer",
  "The trading row does not say signer: not built.",
  "A signer that does not exist must not be described as if it does (R11).",
  "Set signer to \"not built\" until a reviewed signer exists.",
  changeAlt,
  doc
);
need(
  Boolean(tr) && Array.isArray(tr.caps) && tr.caps.length >= 8,
  "trading:caps",
  "The trading row holds " + ((tr && tr.caps) || []).length + " caps.",
  "A short cap list is a loose boundary.",
  "Put the caps back, as TRADING.md lists them.",
  changeAlt,
  doc
);

// 11. The project loop: the function still forces the project, the mode and the kinds
//     the hub gives the relay. test/relay-agent.test.mjs runs the code; this holds the text.
const loop = contract.loop;
const fn = loop ? readFileSync(join(root, loop.function), "utf8") : "";
const loopFacts = loop
  ? [
      ["table", 'const LOOP_TABLE = "' + loop.table + '"'],
      ["project", 'const LOOP_PROJECT = "' + loop.project + '"'],
      ["mode", 'const LOOP_MODE = "' + loop.mode + '"'],
      ["kinds", "const LOOP_KINDS = [" + loop.kinds.map((k) => '"' + k + '"').join(", ") + "]"],
      ["forced-project", "p_project: LOOP_PROJECT,"],
      ["forced-mode", "p_mode: LOOP_MODE,"],
    ]
  : [];
need(
  Boolean(loop),
  "loop:row",
  "contract.json holds no loop row.",
  "The project, mode and kinds the relay writes into the hub would exist only in code.",
  "Put the loop object back in contract.json.",
  changeAlt,
  doc
);
for (const [id, text] of loopFacts) {
  need(
    fn.includes(text),
    "loop:" + id,
    loop.function + " no longer holds: " + text,
    "The function must force this, or a caller with the relay token could write as another project, as a simulation, or with a kind the hub refuses.",
    "Put this exact text back: " + text,
    changeAlt,
    loop.doc
  );
}

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
